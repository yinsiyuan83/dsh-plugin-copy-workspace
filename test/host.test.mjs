/* 宿主端自测：不依赖 DSH，只用假的 ctx 跑一遍路由、复制和启动清理。 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cws-test-'))
process.env.DSH_HOME = HOME
fs.mkdirSync(path.join(HOME, 'sessions', '--D-github--', 'session-1111'), { recursive: true })
fs.mkdirSync(path.join(HOME, 'sessions', '--D-skill--', 'session-2222'), { recursive: true })
fs.mkdirSync(path.join(HOME, 'storages', 'session_projcache', 'sessions'), { recursive: true })
fs.writeFileSync(path.join(HOME, 'sessions', '--D-github--', 'session-1111', 'session.v4.jsonl.zstd'), Buffer.alloc(2048))
fs.writeFileSync(path.join(HOME, 'sessions', '--D-skill--', 'session-2222', 'session.v4.jsonl.zstd'), Buffer.alloc(1024))
const cacheRow = (title, cwd, createdAt) =>
	JSON.stringify({
		version: 7,
		record: {
			identity: { formatVersion: 4, createdAt, cwd, isSeeded: true, inheritedEventCount: 3 },
			rows: { title: { val: title } },
		},
	})
fs.writeFileSync(path.join(HOME, 'storages', 'session_projcache', 'sessions', 'session-1111.json'), cacheRow('Old copy', 'D:\\github', 1700000000000))
fs.writeFileSync(path.join(HOME, 'storages', 'session_projcache', 'sessions', 'session-2222.json'), cacheRow('Live copy', 'D:\\skill', 1700000001000))
fs.writeFileSync(path.join(HOME, 'copy-workspace-pending.json'), JSON.stringify({ ids: ['session-1111', 'session-2222', 'session-3333'] }))

const plugin = await import('../lib/index.js')

const routes = new Map()
const tools = []
const calls = { archive: [], unarchive: [], detach: [], attach: [], create: [], rename: [], mount: [], observe: [] }
let pendingInject = null
let unarchiveFailure = false
const fakeSession = { id: 'session-2222' }

const workspaces = {
	'w-skill': {
		id: 'w-skill', title: 'skill', path: 'D:\\skill',
		_ids: ['session-2222'],
		get sessionIds() { return this._ids },
		async attachSession(id) { calls.attach.push(id); this._ids.push(id) },
		async detachSession(id) { calls.detach.push({ id, fileExists: fs.existsSync(path.join(HOME, 'sessions', '--D-github--', id)) }); this._ids = this._ids.filter((x) => x !== id) },
	},
	'w-broken': {
		id: 'w-broken', title: 'broken', path: 'D:\\broken', sessionIds: [],
		async attachSession() { throw new Error('workspace attach exploded') },
		async detachSession() {},
	},
	'w-github': {
		id: 'w-github', title: 'github', path: 'D:\\github', sessionIds: [],
		async attachSession() {},
		async detachSession() {},
	},
}
const services = {
	connection: { fetch: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path) } } },
	tools: { register(def) { tools.push(def); return () => {} } },
	agents: { async create(opts) { calls.create.push(opts); return { agent: { session: fakeSession } } } },
	sessionQuery: {
		async observeSession(id, options) {
			calls.observe.push({ id, options })
			return {
				header: { id, cwd: 'D:\\github', agentPreset: 'default' },
				events: [
					{ seq: 0, type: 'session/header' },
					{ seq: 1, type: 'turn/start' },
					{ seq: 2, type: 'turn/end' },
					{ seq: 3, type: 'session/title', data: { title: 'Src' } },
					{ seq: 4, type: 'command/run' },
				],
				[Symbol.dispose]() {},
			}
		},
	},
	agentPresets: { async resolve(id) { return { id: id ?? 'default' } }, async mount(ctx, id) { calls.mount.push(id) } },
	agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
	sessionTitle: { get: () => ({ title: 'Src' }), rename: (s, t) => calls.rename.push(t) },
	sessions: { get: (id) => (id === 'session-2222' ? fakeSession : undefined) },
	workspaceRegistry: {
		get: (id) => workspaces[id],
		list: () => Object.values(workspaces),
		async archiveSession(id, opts) { calls.archive.push({ id, opts }) },
		async unarchiveSession(id) { if (unarchiveFailure) throw new Error('storage down'); calls.unarchive.push(id) },
	},
}
const ctx = {
	connection: services.connection,
	tools: services.tools,
	agents: services.agents,
	sessionQuery: services.sessionQuery,
	workspaceRegistry: services.workspaceRegistry,
	agentDefaultModel: services.agentDefaultModel,
	get(name) { return services[name] },
	logger: { warn() {}, info() {} },
	effect(fn) { return fn() },
	inject(deps, cb) { pendingInject = cb },
}
plugin.apply(ctx)
pendingInject(ctx)
await new Promise((r) => setTimeout(r, 50))

const callRoute = async (routePath, body) => {
	const res = await routes.get(routePath).fetch(new Request('http://dsh.local' + routePath, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	}))
	return { status: res.status, json: await res.json() }
}
const readPending = () => JSON.parse(fs.readFileSync(path.join(HOME, 'copy-workspace-pending.json'), 'utf8')).ids
let passed = 0
const check = (name, fn) => {
	try { fn(); passed++ } catch (error) { console.error('FAIL', name, '\n ', error.message); process.exitCode = 1 }
}

check('four POST routes with buffered request bodies', () => {
	assert.equal(routes.size, 4)
	for (const route of routes.values()) {
		assert.deepEqual(route.methods, ['POST'])
		assert.equal(route.requestBody, 'buffered')
	}
})
check('tool registered', () => assert.equal(tools[0].name, 'copy_session_to_workspace'))
check('boot cleanup drops missing dir, keeps live session', () => assert.deepEqual(readPending(), ['session-2222']))
const listing = await callRoute('/api/plugin/copy-workspace/pending', {})
check('pending item fields', () => {
	assert.equal(listing.json.ok, true)
	assert.deepEqual(listing.json.items.map((i) => [i.sessionId, i.title, i.workspace, i.sizeBytes]), [['session-2222', 'Live copy', 'skill', 1024]])
})
const del = await callRoute('/api/plugin/copy-workspace/delete', { sessionId: 'session-4444' })
check('delete archives and queues', () => {
	assert.equal(del.status, 200)
	assert.ok(calls.archive.some((a) => a.id === 'session-4444' && a.opts.stopActivity === true))
	assert.ok(readPending().includes('session-4444'))
})
const bad = await routes.get('/api/plugin/copy-workspace/delete').fetch(new Request('http://dsh.local/x', { method: 'POST', body: 'not json' }))
check('bad JSON -> 400', () => assert.equal(bad.status, 400))
const missingId = await callRoute('/api/plugin/copy-workspace/delete', {})
check('missing sessionId -> 400', () => assert.equal(missingId.status, 400))
const traversal = await callRoute('/api/plugin/copy-workspace/delete', { sessionId: '..\\..\\evil' })
check('path-like sessionId -> 400', () => assert.equal(traversal.status, 400))
const copy = await callRoute('/api/plugin/copy-workspace/copy', { sessionId: 'session-1111', workspaceId: 'w-skill' })
check('copy: seed stops at last completed turn', () => {
	assert.equal(copy.status, 200)
	const created = calls.create[0]
	assert.equal(created.seed.length, 4)
	assert.equal(created.inheritedEventCount, 4)
	assert.equal(created.meta.cwd, 'D:\\skill')
	assert.equal(created.meta.parentSession, 'session-1111')
	assert.equal(created.meta.isSeeded, true)
	assert.equal(calls.rename[0], 'Src（副本）')
	assert.ok(calls.attach.includes(copy.json.sessionId))
	assert.equal(typeof created.setup, 'function')
	assert.equal(created.signal instanceof AbortSignal, true)
	assert.equal(calls.observe[0].options.projectionMode, 'none')
})
const unknown = await callRoute('/api/plugin/copy-workspace/copy', { sessionId: 'session-1111', workspaceId: 'nope' })
check('copy: unknown workspace -> 400', () => assert.equal(unknown.status, 400))
const sameWs = await callRoute('/api/plugin/copy-workspace/copy', { sessionId: 'session-1111', workspaceId: 'w-github' })
check('copy: owner workspace -> 400', () => {
	assert.equal(sameWs.status, 400)
	assert.match(sameWs.json.error, /已经在目标工作区/)
})
const broken = await callRoute('/api/plugin/copy-workspace/copy', { sessionId: 'session-1111', workspaceId: 'w-broken' })
check('attach failure archives the orphan copy', () => {
	assert.equal(broken.status, 400)
	assert.equal(calls.archive.at(-1).opts.stopActivity, true)
})
fs.writeFileSync(path.join(HOME, 'copy-workspace-pending.json'), JSON.stringify({ ids: ['session-7777'] }))
unarchiveFailure = true
const failedUncancel = await callRoute('/api/plugin/copy-workspace/uncancel', { sessionId: 'session-7777' })
unarchiveFailure = false
check('failed restore keeps the queue entry', () => {
	assert.equal(failedUncancel.status, 400)
	assert.ok(readPending().includes('session-7777'))
})
const okUncancel = await callRoute('/api/plugin/copy-workspace/uncancel', { sessionId: 'session-7777' })
check('restore unarchives and removes from queue', () => {
	assert.equal(okUncancel.status, 200)
	assert.ok(calls.unarchive.includes('session-7777'))
	assert.ok(!readPending().includes('session-7777'))
})

/* 模拟第二次启动：队列里的会话删目录、解记账、清归档 */
for (const id of ['session-4444', 'session-5555', 'session-6666']) {
	fs.mkdirSync(path.join(HOME, 'sessions', '--D-github--', id), { recursive: true })
	fs.writeFileSync(path.join(HOME, 'sessions', '--D-github--', id, 'session.v4.jsonl.zstd'), 'x')
}
services.sessions.get = () => undefined
workspaces['w-skill']._ids.push('session-4444')
fs.writeFileSync(path.join(HOME, 'copy-workspace-pending.json'), JSON.stringify({ ids: ['session-4444', 'session-5555', 'session-6666'] }))
const detachBefore = calls.detach.length
pendingInject(ctx)
await new Promise((r) => setTimeout(r, 50))
check('cleanup removes the dir and empties the queue', () => {
	assert.equal(fs.existsSync(path.join(HOME, 'sessions', '--D-github--', 'session-4444')), false)
	assert.deepEqual(readPending(), [])
	assert.ok(fs.existsSync(path.join(HOME, 'sessions', '--D-skill--', 'session-2222')))
})
check('cleanup detaches before deleting and clears the archive flag', () => {
	const detach = calls.detach.slice(detachBefore).find((d) => d.id === 'session-4444')
	assert.ok(detach && detach.fileExists === true)
	assert.ok(calls.unarchive.includes('session-4444'))
})

/* ---- 附件回收：只删没有任何剩余会话引用的对象 ---- */
const GC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cws-test-gc-'))
process.env.DSH_HOME = GC_HOME
const hex = (c) => c.repeat(64)
const hRef = hex('a')
const hPending = hex('b')
const hOrphan = hex('c')
const hIndex = hex('d')
const hExpired = hex('e')
const hFresh = hex('f')
const gcObjects = path.join(GC_HOME, 'attachments', 'v1', 'objects')
const old = new Date(Date.now() - 2 * 3600 * 1000)
const putObject = (hash, mtime) => {
	const dir = path.join(gcObjects, hash.slice(0, 2))
	fs.mkdirSync(dir, { recursive: true })
	const file = path.join(dir, hash)
	fs.writeFileSync(file, 'x'.repeat(10))
	if (mtime !== undefined) fs.utimesSync(file, mtime, mtime)
}
for (const hash of [hRef, hPending, hOrphan, hIndex, hExpired]) putObject(hash, old)
putObject(hFresh)
fs.writeFileSync(path.join(gcObjects, 'ff', 'readme.txt'), 'not an object')
const gcSessions = path.join(GC_HOME, 'sessions', '--D-x--')
fs.mkdirSync(path.join(gcSessions, 'session-live-a'), { recursive: true })
fs.mkdirSync(path.join(gcSessions, 'session-pending-b'), { recursive: true })
const writeLog = (id, text) =>
	fs.writeFileSync(path.join(gcSessions, id, 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(text)))
fs.writeFileSync(path.join(gcSessions, 'session-live-a', 'session.v4.jsonl.zstd'), 'not zstd')
writeLog('session-pending-b', JSON.stringify({ t: 'msg', ref: hPending }))
fs.mkdirSync(path.join(GC_HOME, 'llm-deepseek'), { recursive: true })
fs.writeFileSync(
	path.join(GC_HOME, 'llm-deepseek', 'files-v3.json'),
	JSON.stringify({
		formatVersion: 3,
		records: [
			{ attachmentId: 'sha256:' + hIndex, expiresAt: Date.now() + 3600 * 1000 },
			{ attachmentId: 'sha256:' + hExpired, expiresAt: Date.now() - 3600 * 1000 },
		],
	}),
)
fs.writeFileSync(path.join(GC_HOME, 'copy-workspace-pending.json'), JSON.stringify({ ids: ['session-pending-b'] }))
pendingInject(ctx)
await new Promise((r) => setTimeout(r, 100))
check('attachment sweep aborts when a remaining log is unreadable', () => {
	assert.equal(fs.existsSync(path.join(gcSessions, 'session-pending-b')), false)
	assert.ok(fs.existsSync(path.join(gcObjects, hPending.slice(0, 2), hPending)))
	assert.equal(fs.existsSync(path.join(GC_HOME, 'copy-workspace-gc.json')), false)
})
writeLog('session-live-a', JSON.stringify({ t: 'msg', ref: hRef }))
pendingInject(ctx)
await new Promise((r) => setTimeout(r, 200))
check('attachment sweep keeps referenced / indexed / fresh objects, deletes the rest', () => {
	const exists = (hash) => fs.existsSync(path.join(gcObjects, hash.slice(0, 2), hash))
	assert.equal(exists(hRef), true)
	assert.equal(exists(hIndex), true)
	assert.equal(exists(hFresh), true)
	assert.equal(exists(hPending), false)
	assert.equal(exists(hOrphan), false)
	assert.equal(exists(hExpired), false)
	assert.ok(fs.existsSync(path.join(gcObjects, 'ff', 'readme.txt')))
	assert.ok(fs.existsSync(path.join(GC_HOME, 'copy-workspace-gc.json')))
})

console.log(`host tests: ${passed} passed${process.exitCode ? ', some FAILED' : ''}`)
