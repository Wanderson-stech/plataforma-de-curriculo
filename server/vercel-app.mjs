import { timingSafeEqual } from 'node:crypto';
import { initialData } from '../web/data.js';

function mergeOwnerProfile(state, seed, baseline = {}) {
  if (state.radarProfileImport20261207V2 === true) return null;
  const previous = state.profile ?? {};
  const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
  const list = (value, separator) => String(value ?? '').split(separator).map(s => s.trim()).filter(Boolean);
  const withoutOld = (value, old, separator) => {
    const keys = new Set(list(old, separator).map(normalize));
    return list(value, separator).filter(s => !keys.has(normalize(s))).join(separator);
  };
  const combine = (first, second, separator) => [...new Map([...list(first, separator), ...list(second, separator)].map(s => [normalize(s), s])).values()].join(separator === ',' ? ', ' : '\n');
  const experiences = [...(previous.experiences ?? [])];
  const prepared = seed.experiences.map(raw => {
    const item = {...raw, evidence:(raw.evidence ?? []).filter(s => !s.startsWith('Retenção de cesta: teste A/B com e sem cupom; relatório histórico'))};
    const oldSeed = baseline.experiences?.find(old => old.id === item.id) ?? {};
    const idx = experiences.findIndex(old => old.id === item.id || 
      (normalize(old.title) === normalize(item.title) && (normalize(old.company) === normalize(item.company) || normalize(old.period) === normalize(oldSeed.period))));
    if (idx < 0) return item;
    const [old] = experiences.splice(idx, 1);
    const oldEvidence = new Set((oldSeed.evidence ?? []).map(normalize));
    return { ...old, ...item, id: old.id ?? item.id, skills: combine(item.skills, old.skills, ','),
      activities: combine(item.activities, withoutOld(old.activities, oldSeed.activities, '\n'), '\n'),
      evidence: [...new Set([...(item.evidence ?? []), ...(old.evidence ?? []).filter(s => !oldEvidence.has(normalize(s)))])] };
  });
  const profile = { ...previous };
  for (const field of ['role','summary','goal','formation','certifications','languages']) {
    if (!profile[field]?.trim() && seed[field]?.trim()) profile[field] = seed[field];
  }
  for (const field of ['name','location','email','portfolio']) {
    if (!profile[field]?.trim() && seed[field]?.trim()) profile[field] = seed[field];
  }
  profile.skills = combine(seed.skills, previous.skills, ',');
  profile.projects = combine(seed.projects, withoutOld(previous.projects, baseline.projects, '\n'), '\n');
  profile.documents = combine(seed.documents, previous.documents, '\n');
  profile.experiences = [...prepared, ...experiences];
  return { ...state, profile, radarProfileImport20261207: true, radarProfileImport20261207V2: true };
}

function rewriteOwnerProfile(state, patch) {
  if (state.radarProfileImport20261207V3 === true) return null;
  const previous = state.profile ?? {};
  const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
  const experiences = (previous.experiences ?? []).map(item => {
    const replacement = patch.experiences.find(e => e.id === item.id || normalize(e.title) === normalize(item.title));
    if (!replacement) return item;
    return { ...item, ...replacement, id: item.id, period: replacement.period ?? item.period };
  });
  if (patch.experiences.some(e => !experiences.some(item => normalize(item.title) === normalize(e.title)))) {
    throw new Error('Experiência original não encontrada.');
  }
  const projectContext = previous.projectContext ?? {
    projects: previous.projects,
    experiences: (previous.experiences ?? []).map(({id,title,description,activities,evidence}) => ({id,title,description,activities,evidence}))
  };
  return { ...state, radarProfileImport20261207V3: true, profile: { ...previous, role: patch.role, summary: patch.summary, projects: patch.projects, experiences, projectContext } };
}

async function applyOwnerProfile(database, userId, rawSeed, makeInitialData, rawBaseline, merger = mergeOwnerProfile) {
  if (!rawSeed || userId !== 'radar-owner') return;
  const seed = JSON.parse(rawSeed);
  const baseline = rawBaseline ? JSON.parse(rawBaseline) : {};
  if ((!seed?.name && !seed?.summary) || !Array.isArray(seed.experiences) || seed.experiences.length !== 3) throw new Error('Perfil preparado inválido.');
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await database.prepare('SELECT revision, record FROM workspaces WHERE user_id = ?').bind(userId).first();
    const state = row ? JSON.parse(row.record) : makeInitialData();
    const next = merger(state, seed, baseline);
    if (!next) return;
    const record = JSON.stringify(next);
    const written = row
      ? await database.prepare('UPDATE workspaces SET record = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?').bind(record, userId, row.revision).run()
      : await database.prepare('INSERT INTO workspaces (user_id, revision, record) VALUES (?, 1, ?) ON CONFLICT(user_id) DO NOTHING').bind(userId, record).run();
    if (written.meta.changes === 1) return;
  }
  throw new Error('O perfil mudou durante a atualização.');
}

function correctOwnerExperienceClassification(state) {
  if (!state?.profile || state.radarProfileB2BCorrection20261207 === true) return null;
  const revise = value => {
    if (typeof value !== 'string' || !/\bB2B\b/i.test(value)) return value;
    return value
      .replace(/\b(plataformas?|ferramentas?|sistemas?|produtos?|soluções?)\s+(intern[oa]s?)\s+B2B\b/gi,'$1 $2')
      .replace(/\b(plataformas?|ferramentas?|sistemas?|produtos?|soluções?)\s+B2B\s+(intern[oa]s?)\b/gi,'$1 $2')
      .replace(/\bB2B\s*(?:e|\/|&)\s*B2C\b/gi,'B2C')
      .replace(/\bB2C\s*(?:e|\/|&)\s*B2B\b/gi,'B2C')
      .replace(/\bB2B\b/gi,'de uso interno');
  };
  const skills = value => {
    if (typeof value !== 'string' || !/\bB2B\b/i.test(value)) return value;
    return value.split(',').map(s=>s.trim()).filter(s=>!/^B2B$/i.test(s)).map(revise).filter(Boolean).join(', ');
  };
  const reviseRecord = item => {
    if (!item || typeof item !== 'object') return item;
    const next = {...item};
    for(const key of ['role','summary','goal','description','activities','projects','title']) {
      if(typeof next[key]==='string')next[key]=revise(next[key]);
    }
    if(typeof next.skills==='string')next.skills=skills(next.skills);
    if(Array.isArray(next.evidence)) next.evidence=next.evidence.filter(s=>typeof s!=='string'||!/^B2B$/i.test(s.trim())).map(revise);
    return next;
  };
  const profile = reviseRecord(state.profile);
  profile.experiences = (state.profile.experiences??[]).map(reviseRecord);
  if (profile.projectContext && typeof profile.projectContext==='object') {
    profile.projectContext = reviseRecord(profile.projectContext);
    if(Array.isArray(profile.projectContext.experiences))profile.projectContext.experiences=profile.projectContext.experiences.map(reviseRecord);
  }
  return {...state,profile,radarProfileB2BCorrection20261207:true};
}

async function applyOwnerClassificationCorrection(database,userId){
  if(userId!=='radar-owner')return;
  for(let attempt=0;attempt<5;attempt++){
    const row=await database.prepare('SELECT revision, record FROM workspaces WHERE user_id = ?').bind(userId).first();
    if(!row)return;
    const next=correctOwnerExperienceClassification(JSON.parse(row.record));
    if(!next)return;
    const written=await database.prepare('UPDATE workspaces SET record = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?').bind(JSON.stringify(next),userId,row.revision).run();
    if(written.meta.changes===1)return;
  }
  throw Error('O perfil mudou durante a correção.');
}

function matchingBearer(request, secret) {
  if (!secret) return false;
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createVercelApp({ worker, database, identity, env = process.env }) {
  return async function serve(request) {
    const { pathname } = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.delete('oai-authenticated-user-id');
    const bindings = {
      DB: database,
      OPENAI_API_KEY: env.OPENAI_API_KEY,
      AI_GATEWAY_API_KEY: env.AI_GATEWAY_API_KEY
    };

    if (pathname === '/api/discovery/scheduled') {
      if (!['GET', 'POST'].includes(request.method) || headers.has('origin') ||
          !matchingBearer(request, env.CRON_SECRET)) {
        return new Response(null, { status: 401 });
      }
      headers.delete('authorization');
      return worker.fetch(new Request(request.url, { method: 'POST', headers }), bindings);
    }

    if (pathname.startsWith('/api/')) {
      const userId = await identity(request);
      if (!userId) return Response.json({ error: 'Entre com sua conta para acessar o Radar.' }, {
        status: 401, headers: { 'cache-control': 'no-store' }
      });
      if (pathname === '/api/workspace' && request.method === 'GET') {
        await applyOwnerProfile(database, userId, env.RADAR_OWNER_PROFILE_20261207_V2, initialData, env.RADAR_OWNER_PROFILE_20261207);
        await applyOwnerProfile(database, userId, env.RADAR_OWNER_PROFILE_20261207_V3, initialData, undefined, rewriteOwnerProfile);
        await applyOwnerClassificationCorrection(database, userId);
      }
      headers.set('oai-authenticated-user-id', userId);
    }
    headers.delete('authorization');
    return worker.fetch(new Request(request, { headers }), bindings);
  };
}
