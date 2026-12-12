-- Bridge scheduled browser-rendering failures into deduplicated incidents and owner notifications.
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
        WHEN EXCLUDED.occurrences > owner_controls.notifications.occurrences THEN 'unread'
        WHEN EXCLUDED.status='read' THEN 'read'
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

CREATE OR REPLACE FUNCTION owner_controls.sync_browser_check_incident()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog,owner_controls
AS $$
DECLARE
  v_check_key text := 'browser:'||NEW.route||':'||NEW.viewport;
  v_title text := 'Browser rendering failed: '||NEW.route||' ('||NEW.viewport||')';
BEGIN
  IF NEW.status='failed' THEN
    INSERT INTO owner_controls.incidents(
      check_key,title,severity,status,occurrences,first_seen_at,last_seen_at,details
    ) VALUES (
      v_check_key,v_title,
      CASE WHEN NEW.route IN ('/login','/register') THEN 'high' ELSE 'medium' END,
      'open',1,now(),now(),
      jsonb_build_object(
        'source','scheduled_browser_scan','route',NEW.route,'viewport',NEW.viewport,
        'httpStatus',NEW.http_status,'pageErrors',NEW.page_errors,
        'failedAssets',NEW.failed_assets,'horizontalOverflow',NEW.horizontal_overflow,
        'reason',NEW.reason,'runId',NEW.run_id
      )
    )
    ON CONFLICT (check_key) WHERE status IN ('open','acknowledged')
    DO UPDATE SET
      last_seen_at=now(),
      occurrences=owner_controls.incidents.occurrences+1,
      severity=EXCLUDED.severity,
      details=EXCLUDED.details;
  ELSE
    UPDATE owner_controls.incidents
    SET status='resolved',resolved_at=now(),last_seen_at=now()
    WHERE check_key=v_check_key AND status IN ('open','acknowledged');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION owner_controls.sync_browser_check_incident() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION owner_controls.sync_incident_notification() FROM PUBLIC,anon,authenticated;

DROP TRIGGER IF EXISTS owner_controls_browser_check_incident_sync ON owner_controls.browser_scan_checks;
CREATE TRIGGER owner_controls_browser_check_incident_sync
AFTER INSERT OR UPDATE OF status,http_status,page_errors,failed_assets,horizontal_overflow,reason
ON owner_controls.browser_scan_checks
FOR EACH ROW EXECUTE FUNCTION owner_controls.sync_browser_check_incident();
