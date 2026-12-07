import { importOwnerSnapshot } from './snapshot-db.mjs';

const limit = 3_000_000;

function page(message = '', status = 200) {
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>Importar backup · Radar</title><link rel="stylesheet" href="/styles.css">
  <main class="content"><section class="panel settings-panel"><h1>Importar backup</h1>
  <p>Selecione o arquivo radar-backup.json baixado da sua conta anterior.</p>
  <form method="post" enctype="multipart/form-data" action="/importar" class="fields">
  <label class="field">Arquivo de backup <input type="file" name="backup" accept=".json,application/json" required></label>
  <div class="action-row"><button class="button primary">Importar para o Radar</button><a href="/#configuracoes">Voltar</a></div>
  ${message ? '<p role="status">' + message + '</p>' : ''}</form></section></main></html>`, {
    status, headers: {
      'content-type':'text/html; charset=utf-8', 'cache-control':'no-store', 'referrer-policy':'strict-origin',
      'content-security-policy': "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'"
    }
  });
}

export function createBackupImport({ identity, store, origin, validateWorkspace }) {
  return async function handle(request) {
    const owner = identity(request);
    if (!owner) return new Response(null, { status: 303, headers: { location: '/entrar', 'cache-control': 'no-store' } });
    if (request.method === 'GET') return page();
    if (request.method !== 'POST' || request.headers.get('origin') !== origin ||
        !request.headers.get('content-type')?.startsWith('multipart/form-data;')) {
      return new Response(null, { status: 403 });
    }
    if (Number(request.headers.get('content-length')) > limit) return page('O backup excede o limite de 3 MB.', 413);
    let backup;
    try {
      const file = (await request.formData()).get('backup');
      if (!(file instanceof File) || file.size > limit) return page('Selecione um backup do Radar de até 3 MB.', 400);
      backup = JSON.parse(await file.text());
      if (backup?.format !== 'radar-workspace-v1' || !validateWorkspace(JSON.parse(backup.workspace.record))) {
        return page('Selecione um backup completo do Radar.', 400);
      }
    } catch {
      return page('O arquivo não é um backup válido do Radar.', 400);
    }
    if (await store.read()) return page('Este espaço já tem registros. A importação preservou os dados atuais.', 409);
    try {
      await importOwnerSnapshot(store, owner, backup);
    } catch {
      return page('O backup não pôde ser importado. Confira se escolheu o arquivo completo ou tente novamente.', 409);
    }
    return new Response(null, { status: 303, headers: { location: '/#perfil', 'cache-control': 'no-store' } });
  };
}
