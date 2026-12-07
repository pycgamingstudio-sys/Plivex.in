-- Owner-only incident actions, in-app notifications and audit review.
CREATE TABLE IF NOT EXISTS owner_controls.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_key text NOT NULL UNIQUE,
  incident_id uuid REFERENCES owner_controls.incidents(id) ON DELETE SET NULL,
  severity text NOT NULL CHECK (severity IN ('critical','high','medium','low')),
  title text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'unread' CHECK (status IN ('unread','read','resolved')),
  occurrences integer NOT NULL DEFAULT 1 CHECK (occurrences > 0),
  first_seen_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS owner_controls_notifications_status_idx
  ON owner_controls.notifications(status,last_seen_at DESC);
ALTER TABLE owner_controls.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON owner_controls.notifications FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON owner_controls.notifications TO service_role;

CREATE OR REPLACE FUNCTION owner_controls.sync_incident_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, owner_controls
AS $$
BEGIN
  IF NEW.status IN ('open','acknowledged') THEN
    INSERT INTO owner_controls.notifications(
      notification_key,incident_id,severity,title,message,status,occurrences,first_seen_at,last_seen_at
    ) VALUES (
      'incident:'||NEW.id::text,NEW.id,NEW.severity,NEW.title,
      'Incident '||NEW.status||'. Review the incident evidence in Platform Owner Controls.',
      CASE WHEN NEW.status='acknowledged' THEN 'read' ELSE 'unread' END,
      NEW.occurrences,NEW.first_seen_at,NEW.last_seen_at
    )
    ON CONFLICT(notification_key) DO UPDATE SET
      severity=EXCLUDED.severity,
      title=EXCLUDED.title,
      message=EXCLUDED.message,
      status=CASE
        WHEN EXCLUDED.status='read' THEN 'read'
        WHEN EXCLUDED.occurrences > owner_controls.notifications.occurrences THEN 'unread'
        WHEN owner_controls.notifications.status='resolved' THEN 'unread'
        ELSE owner_controls.notifications.status
      END,
      occurrences=GREATEST(owner_controls.notifications.occurrences,EXCLUDED.occurrences),
      last_seen_at=EXCLUDED.last_seen_at,
      updated_at=now();
  ELSE
    UPDATE owner_controls.notifications
    SET status='resolved',last_seen_at=NEW.last_seen_at,updated_at=now()
    WHERE incident_id=NEW.id AND status<>'resolved';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION owner_controls.sync_incident_notification() FROM PUBLIC,anon,authenticated;

DROP TRIGGER IF EXISTS owner_controls_incident_notification_sync ON owner_controls.incidents;
CREATE TRIGGER owner_controls_incident_notification_sync
AFTER INSERT OR UPDATE OF status,occurrences,last_seen_at,severity,title
ON owner_controls.incidents
FOR EACH ROW EXECUTE FUNCTION owner_controls.sync_incident_notification();

INSERT INTO owner_controls.notifications(
  notification_key,incident_id,severity,title,message,status,occurrences,first_seen_at,last_seen_at
)
SELECT 'incident:'||i.id::text,i.id,i.severity,i.title,
  'Existing active incident. Review its evidence in Platform Owner Controls.',
  CASE WHEN i.status='acknowledged' THEN 'read' ELSE 'unread' END,
  i.occurrences,i.first_seen_at,i.last_seen_at
FROM owner_controls.incidents i
WHERE i.status IN ('open','acknowledged')
ON CONFLICT(notification_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.owner_controls_update_incident(
  p_incident_id uuid,
  p_decision text,
  p_actor_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_incident owner_controls.incidents%ROWTYPE;
  v_previous text;
BEGIN
  IF p_incident_id IS NULL OR p_actor_user_id IS NULL
    OR p_decision IS NULL OR p_decision NOT IN ('acknowledged','resolved') THEN
    RAISE EXCEPTION 'Invalid incident action' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_incident FROM owner_controls.incidents
  WHERE id=p_incident_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Incident not found' USING ERRCODE='P0002';
  END IF;
  v_previous:=v_incident.status;
  IF v_previous='resolved' THEN
    RAISE EXCEPTION 'Resolved incident cannot be changed' USING ERRCODE='22023';
  END IF;
  IF p_decision='acknowledged' AND v_previous='open' THEN
    UPDATE owner_controls.incidents SET status='acknowledged' WHERE id=p_incident_id;
  ELSIF p_decision='resolved' THEN
    UPDATE owner_controls.incidents SET status='resolved',resolved_at=now(),last_seen_at=now()
    WHERE id=p_incident_id;
  END IF;
  INSERT INTO owner_controls.audit_events(actor_user_id,action,source,outcome,details)
  VALUES(p_actor_user_id,'incident_'||p_decision,'owner_dashboard','accepted',
    jsonb_build_object('incidentId',p_incident_id,'previousStatus',v_previous,'newStatus',p_decision));
  RETURN jsonb_build_object('id',p_incident_id,'previousStatus',v_previous,'status',p_decision,'updatedAt',now());
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_incidents_overview()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_incidents jsonb;
  v_open integer;
  v_acknowledged integer;
  v_critical integer;
BEGIN
  SELECT count(*) FILTER (WHERE status='open')::integer,
    count(*) FILTER (WHERE status='acknowledged')::integer,
    count(*) FILTER (WHERE status IN ('open','acknowledged') AND severity='critical')::integer
  INTO v_open,v_acknowledged,v_critical
  FROM owner_controls.incidents;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',i.id,'checkKey',i.check_key,'title',i.title,'severity',i.severity,
    'status',i.status,'occurrences',i.occurrences,'firstSeenAt',i.first_seen_at,
    'lastSeenAt',i.last_seen_at,'resolvedAt',i.resolved_at,'details',i.details
  ) ORDER BY CASE i.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,i.last_seen_at DESC),'[]'::jsonb)
  INTO v_incidents
  FROM (SELECT * FROM owner_controls.incidents ORDER BY last_seen_at DESC LIMIT 100) i;

  UPDATE owner_controls.module_registry
  SET status=CASE WHEN v_critical>0 THEN 'Failed' WHEN v_open+v_acknowledged>0 THEN 'Degraded' ELSE 'Verified healthy' END,
    summary=format('%s open and %s acknowledged incidents; %s critical. Incident records are deduplicated by check key.',v_open,v_acknowledged,v_critical),
    last_checked_at=now(),updated_at=now()
  WHERE module_key='incident-management';

  RETURN jsonb_build_object('incidents',v_incidents,'openCount',v_open,
    'acknowledgedCount',v_acknowledged,'criticalCount',v_critical,'checkedAt',now());
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_notifications_overview()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_notifications jsonb;
  v_unread integer;
BEGIN
  SELECT count(*)::integer INTO v_unread FROM owner_controls.notifications WHERE status='unread';
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',n.id,'incidentId',n.incident_id,'severity',n.severity,'title',n.title,
    'message',n.message,'status',n.status,'occurrences',n.occurrences,
    'firstSeenAt',n.first_seen_at,'lastSeenAt',n.last_seen_at
  ) ORDER BY CASE n.status WHEN 'unread' THEN 1 WHEN 'read' THEN 2 ELSE 3 END,n.last_seen_at DESC),'[]'::jsonb)
  INTO v_notifications
  FROM (SELECT * FROM owner_controls.notifications ORDER BY last_seen_at DESC LIMIT 100) n;

  UPDATE owner_controls.module_registry
  SET status='Verified healthy',
    summary=format('In-app owner notification queue available; %s unread notifications. External email/SMS delivery is not configured by this module.',v_unread),
    last_checked_at=now(),updated_at=now()
  WHERE module_key='notification-center';

  RETURN jsonb_build_object('notifications',v_notifications,'unreadCount',v_unread,'checkedAt',now());
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_mark_notification(
  p_notification_id uuid,
  p_decision text,
  p_actor_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_previous text;
BEGIN
  IF p_notification_id IS NULL OR p_actor_user_id IS NULL
    OR p_decision IS NULL OR p_decision NOT IN ('read','unread') THEN
    RAISE EXCEPTION 'Invalid notification action' USING ERRCODE='22023';
  END IF;
  SELECT status INTO v_previous FROM owner_controls.notifications
  WHERE id=p_notification_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Notification not found' USING ERRCODE='P0002'; END IF;
  IF v_previous='resolved' AND p_decision='unread' THEN
    RAISE EXCEPTION 'Resolved notification cannot be reopened' USING ERRCODE='22023';
  END IF;
  UPDATE owner_controls.notifications SET status=p_decision,updated_at=now()
  WHERE id=p_notification_id AND status<>'resolved';
  INSERT INTO owner_controls.audit_events(actor_user_id,action,source,outcome,details)
  VALUES(p_actor_user_id,'notification_marked_'||p_decision,'owner_dashboard','accepted',
    jsonb_build_object('notificationId',p_notification_id,'previousStatus',v_previous,'newStatus',p_decision));
  RETURN jsonb_build_object('id',p_notification_id,'status',CASE WHEN v_previous='resolved' THEN v_previous ELSE p_decision END,'updatedAt',now());
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_controls_audit_overview()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_events jsonb;
  v_count integer;
BEGIN
  SELECT count(*)::integer INTO v_count FROM owner_controls.audit_events;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',e.id,'actorUserId',e.actor_user_id,'action',e.action,
    'source',e.source,'outcome',e.outcome,'createdAt',e.created_at
  ) ORDER BY e.created_at DESC),'[]'::jsonb)
  INTO v_events
  FROM (SELECT * FROM owner_controls.audit_events ORDER BY created_at DESC LIMIT 100) e;
  UPDATE owner_controls.module_registry
  SET status='Verified healthy',
    summary=format('Private audit log query succeeded; %s total events, latest 100 available. Event payload details are intentionally not exposed in this summary.',v_count),
    last_checked_at=now(),updated_at=now()
  WHERE module_key='audit-logs';
  RETURN jsonb_build_object('events',v_events,'totalCount',v_count,'checkedAt',now());
END;
$$;

REVOKE ALL ON FUNCTION public.owner_controls_update_incident(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_update_incident(uuid,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_incidents_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_incidents_overview() TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_notifications_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_notifications_overview() TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_mark_notification(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_mark_notification(uuid,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.owner_controls_audit_overview() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_controls_audit_overview() TO service_role;
