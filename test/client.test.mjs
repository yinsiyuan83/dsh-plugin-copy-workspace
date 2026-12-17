/* 页面端自测：用假的 React 渲染函数和 fetch，点一遍菜单、复制的忙碌态、队列报错。 */
import assert from 'node:assert/strict'

let loaded
globalThis.window = { __ModuleLoader__: { load: (m) => { loaded = m } } }

const React = {
	createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
	useState: (value) => [value, () => {}],
	useEffect: () => {},
	useRef: () => ({ current: null }),
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let failPending = false
let copyGate = null
globalThis.fetch = async (url, init) => {
	calls.push([String(url), init && init.body])
	if (String(url).endsWith('/copy')) {
		await copyGate.promise
		return { ok: true, status: 200, json: async () => ({ ok: true, workspace: 'B', sessionId: 'new' }) }
	}
	if (String(url).endsWith('/pending')) {
		if (failPending) return { ok: false, status: 500, json: async () => ({ ok: false, error: 'boom' }) }
		return { ok: true, status: 200, json: async () => ({ ok: true, items: [{ sessionId: 'q1', title: 'Queued', workspace: 'A', sizeBytes: 0 }] }) }
	}
	return { ok: true, status: 200, json: async () => ({ ok: true }) }
}
const calls = []
const requireMock = (name) => { if (name === 'react') return React; throw new Error('unexpected require ' + name) }
await import('../client/client.js')
const mod = loaded.factory(requireMock)

const slots = {}
const workspaces = [
	{ workspaceId: 'wA', title: 'A', path: '/a', sessionIds: ['s1'] },
	{ workspaceId: 'wB', title: 'B', path: '/b', sessionIds: [] },
	{ workspaceId: 'wC', title: 'C', path: '/c', sessionIds: [] },
]
mod.apply({
	effect: (fn) => fn(),
	workspaces: { list: { getSnapshot: () => ({ items: workspaces }) } },
	slots: { inject: (name, cb) => cb(), register: (opts, component) => { slots[opts.id] = component } },
})
const menu = slots['copy-workspace']
const rowDelete = slots['copy-workspace-delete']
const dialog = slots['copy-workspace-dialog']
const queueButton = slots['copy-workspace-queue']

const walk = (node, fn) => {
	if (!node || typeof node !== 'object') return
	fn(node)
	for (const child of node.children || []) walk(child, fn)
}
const find = (tree, predicate) => { let hit = null; walk(tree, (n) => { if (!hit && n.props && predicate(n)) hit = n }); return hit }
const text = (tree) => JSON.stringify(tree)
let passed = 0
const check = (name, fn) => { try { fn(); passed++ } catch (error) { console.error('FAIL', name, '\n ', error.message); process.exitCode = 1 } }

menu({ sessionId: 's1', displayTitle: 'Src', useMenuOpenState: () => [true, () => {}], useWorkspaces: (sel) => sel({ items: workspaces }) }).props.onClick()
let tree = dialog({})
const rows = []
walk(tree, (n) => { if (n.props.className === 'cws-row') rows.push(n) })
check('copy targets exclude the owner workspace', () => assert.deepEqual(rows.map((r) => r.children[0].children[0]), ['B', 'C']))

copyGate = promiseGate()
rows[0].props.onClick()
let busy = dialog({})
check('busy label only on the clicked target', () => {
	const labels = []
	walk(busy, (n) => { if (n.props.className === 'cws-row') labels.push(n.children[0].children[0]) })
	assert.deepEqual(labels, ['复制中…', 'C'])
	assert.equal(find(busy, (n) => n.props.className === 'cws-row').props.disabled, true)
})
copyGate.release()
await wait(30)
let done = dialog({})
check('success shows the target and disables the rows', () => {
	assert.match(text(done), /已复制到「B」/)
	assert.equal(find(done, (n) => n.props.className === 'cws-row').props.disabled, true)
})

/* 成功后的自动关窗定时器，不能关掉随后打开的队列窗口 */
find(done, (n) => n.children.includes('取消')).props.onClick()
check('closed dialog is hidden', () => assert.equal(dialog({}).props.style.display, 'none'))
failPending = true
await queueButton({}).props.onClick()
let queue = dialog({})
check('queue error is shown and the empty hint is hidden', () => {
	assert.match(text(queue), /boom/)
	assert.doesNotMatch(text(queue), /队列是空的/)
})
await wait(1500)
queue = dialog({})
check('stale auto-close timer no longer closes a new dialog', () => assert.match(text(queue), /待删除的会话/))

failPending = false
await queueButton({}).props.onClick()
queue = dialog({})
check('queue lists items and zero size is labelled', () => assert.match(text(queue), /大小未知/))
find(queue, (n) => n.children.includes('恢复')).props.onClick()
queue = dialog({})
find(queue, (n) => n.children.includes('确认恢复')).props.onClick()
await wait(10)
queue = dialog({})
check('restore removes the row', () => assert.doesNotMatch(text(queue), /Queued/))

rowDelete({ sessionId: 's2', displayTitle: 'Another' }).props.onClick()
let del = dialog({})
check('delete dialog shows the session title', () => assert.match(text(del), /Another/))
find(del, (n) => n.children.includes('移入待删除') && n.props.className.includes('cws-btn')).props.onClick()
await wait(10)
del = dialog({})
check('delete success message shown', () => assert.match(text(del), /已加入待删除/))

console.log(`client tests: ${passed} passed${process.exitCode ? ', some FAILED' : ''}`)

function promiseGate() {
	let resolve
	const promise = new Promise((r) => { resolve = r })
	return { promise, release: () => resolve() }
}
