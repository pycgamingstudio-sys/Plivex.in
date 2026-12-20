# PR 495 release checks

Production has not been changed by this branch. The previous backup check [50635232555](https://github.com/pycgamingstudio-sys/Plivex.in/actions/runs/50635232555) reported that migration metadata had changed since capture. Verify a fresh restore against the current ledger. Do not rewrite applied history.

1. Confirm release authorization and a green PR at the exact head. Check the production database again by migration name and schema. The initial read found the dependencies and none of the four additions. Hosted migration versions may differ from filenames.
2. Apply only workspace_setup_checkpoint, workspace_conversations, chat_cards_and_media and member_self_leave, in that order. Self-leave uses 20261220163000. No blanket database push.
3. Verify authenticated grants and participant isolation against synthetic users in isolation. Publish manage-workspace-member with its existing authentication checks. Do not deploy unrelated functions.
4. Only then release the UI through the normal main workflow. Onboarding depends on checkpoint persistence. Verify cold and warm launch, setup retry, directory visibility, private messages and departure. See PHONE.md.
5. On regression, restore the prior UI and function first. Leave additive schema intact while investigating. Rollback scripts that drop tables are for empty disposable environments. Never drop live messages, profiles or setup records to recover the UI.

Open work includes closed-app notifications, second-workspace provisioning, automatic branch grouping, full localization, email templates, accessibility and slow-device measurement. Plans and billing are excluded.
