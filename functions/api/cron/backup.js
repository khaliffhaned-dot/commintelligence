import { json } from '../../_lib/intel.js';
import { audit } from '../../_lib/audit.js';
import { runBackup, pruneBackups } from '../../_lib/backup.js';
import { runRetention } from '../../_lib/retention.js';

// POST /api/cron/backup[?force=1]   (header X-Cron-Secret; run daily by cron-worker/, or by hand)
// 1. Backs up the critical tables to R2 (one per UTC day; ?force=1 redoes today's).
// 2. Only if that succeeded: removes backups older than 30 days. If backups are failing, the last good ones are kept, never eaten.
// 3. Removes data past its retention period (see _lib/retention.js). This is after the backup, so what goes is already in it.
// A failed backup is a 500, written to the audit log, and retention does not run.
export async function onRequestPost({ request, env }) {
    const force = new URL(request.url).searchParams.get('force') === '1';
    let backup;
    try {
        backup = await runBackup(env, { force });
    } catch (e) {
        console.error('backup failed', e && e.message);
        await audit(env, { orgId: 'system', actor: 'backup', action: 'backup.failed', detail: String((e && e.message) || e).slice(0, 200) });
        return json({ ok: false, error: 'The backup failed. Nothing was removed.' }, 500);
    }
    const out = { ok: true, backup };
    try { out.removedBackups = await pruneBackups(env); } catch (e) { out.removedBackups = []; out.pruneError = 'could not remove old backups'; console.error('backup prune failed', e && e.message); }
    try { out.retention = await runRetention(env); } catch (e) { out.retention = null; out.retentionError = 'retention did not finish'; console.error('retention failed', e && e.message); }
    return json(out);
}
