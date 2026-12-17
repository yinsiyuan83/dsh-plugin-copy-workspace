/* dsh-plugin-copy-workspace —— 会话的工作区工具：
 * 1) 把会话已完成的历史复制成目标工作区里的新会话（原会话不动）；
 * 2) 把会话标记为待删除：立刻归档，下次启动时从磁盘删除。 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * 和 Session Controller 的 fork 相同的截点规则：最后一个 turn/end，
 * 以及其后不属于新回合的事件（工具收尾、标题等）。
 * @param {readonly {type: string, seq: number}[]} events 完整事件日志。
 * @returns {number | undefined} 可复制的最后一个 seq。
 */
function completedBoundary(events) {
	const lastTurnEnd = events.findLast((event) => event.type === 'turn/end')
	if (lastTurnEnd === undefined) return undefined
	let boundary = lastTurnEnd.seq
	for (const next of events.slice(boundary + 1)) {
		if (next.type === 'turn/start') break
		if (next.type === 'user/message' && next.surfaceOp === 'append') break
		if (next.type === 'agent/inbox/spliced') break
		if (next.type === 'command/run' || next.type === 'command/done') break
		boundary = next.seq
	}
	return boundary
}

/**
 * 两个目录路径是不是同一个：解析符号链接，Windows 下不区分大小写。
 * 两边的写法可能不同（大小写、尾斜杠），不能直接比字符串。
 * @param a 第一个路径。
 * @param b 第二个路径。
 * @returns 是否指向同一个目录。
 */
function samePath(a, b) {
	if (typeof a !== 'string' || typeof b !== 'string') return false
	const norm = (value) => {
		let resolved = path.resolve(value)
		try {
			resolved = fs.realpathSync.native(resolved)
		} catch (error) {
			/* 目录不存在就按 resolve 的结果比 */
		}
		return process.platform === 'win32' ? resolved.toLowerCase() : resolved
	}
	return norm(a) === norm(b)
}

/**
 * 给新副本的标题加「（副本）」，一眼能和原会话区分。
 * 标题服务缺失或改名失败都不影响复制本身。
 * @param ctx 插件上下文。
 * @param session 刚建好的副本会话。
 */
function markCopyTitle(ctx, session) {
	const titleService = ctx.get('sessionTitle')
	if (titleService === undefined) return
	try {
		const snapshot = titleService.get(session)
		const base = snapshot === undefined ? '' : String(snapshot.title || '').trim()
		if (base === '') return
		titleService.rename(session, `${base}（副本）`)
	} catch (error) {
		ctx.logger.warn(`copy-workspace: 给副本改标题失败：${String(error)}`)
	}
}

/**
 * 复制一个会话到目标工作区。
 * @param ctx 插件上下文。
 * @param request 源会话、目标工作区和取消信号。
 * @returns 新会话 id 与目标工作区标题。
 */
async function copySession(ctx, { sessionId, workspaceId, signal }) {
	const target = ctx.workspaceRegistry.get(workspaceId)
	if (target === undefined) throw new Error(`未知的工作区：${workspaceId}`)

	const observed = await ctx.sessionQuery.observeSession(sessionId, { projectionMode: 'none', signal })
	try {
		const header = observed.header
		if (samePath(header.cwd, target.path)) throw new Error('这个会话已经在目标工作区里了。')

		const boundary = completedBoundary(observed.events)
		if (boundary === undefined) throw new Error('这个会话还没有完成的回合，没有可复制的历史。')

		const seed = observed.events.slice(0, boundary + 1)
		const childId = `session-${randomUUID()}`

		let presetId
		let setup
		const presets = ctx.get('agentPresets')
		if (presets !== undefined) {
			presetId = (await presets.resolve(header.agentPreset)).id
			setup = async (agentCtx) => {
				await presets.mount(agentCtx, presetId)
			}
		}

		const { provider, model } = ctx.agentDefaultModel.currentSelection()
		const handle = await ctx.agents.create({
			sessionId: childId,
			seed,
			inheritedEventCount: boundary + 1,
			meta: {
				cwd: target.path,
				parentSession: header.id,
				isSeeded: true,
				...(presetId === undefined ? {} : { agentPreset: presetId }),
			},
			agentOptions: { provider, model },
			signal,
			...(setup === undefined ? {} : { setup }),
		})

		markCopyTitle(ctx, handle.agent.session)
		try {
			await target.attachSession(childId)
		} catch (error) {
			/* 副本已经建出来了，只是没挂上工作区：先归档藏起来，别让它变成列表里的孤岛。 */
			try {
				await ctx.workspaceRegistry.archiveSession(childId, { stopActivity: true })
			} catch (rollbackError) {
				ctx.logger.warn(`copy-workspace: 复制出的 ${childId} 没能归档：${String(rollbackError)}`)
			}
			throw new Error(
				`副本 ${childId} 已创建，但挂到工作区「${target.title}」失败：${error instanceof Error ? error.message : String(error)}`,
			)
		}
		return { sessionId: childId, workspace: target.title, path: target.path }
	} finally {
		observed[Symbol.dispose]?.()
	}
}

/** 复制接口的路径：页面直接 POST 这里，不经过斜杠命令。 */
const COPY_ROUTE = '/api/plugin/copy-workspace/copy'
/** 标记待删除的接口。 */
const DELETE_ROUTE = '/api/plugin/copy-workspace/delete'
/** 查看待删除队列。 */
const PENDING_ROUTE = '/api/plugin/copy-workspace/pending'
/** 取消一条待删除。 */
const UNCANCEL_ROUTE = '/api/plugin/copy-workspace/uncancel'

/**
 * 统一用 JSON 回包。
 * @param status HTTP 状态码。
 * @param payload 响应内容。
 * @returns 一个 JSON Response。
 */
function jsonResponse(status, payload) {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { 'content-type': 'application/json; charset=utf-8' },
	})
}

/** DSH 数据根目录：$DSH_HOME 优先，否则 ~/.dsh。 */
function dshHome() {
	const configured = process.env.DSH_HOME
	if (typeof configured === 'string' && configured.trim() !== '') return path.resolve(configured.trim())
	return path.join(os.homedir(), '.dsh')
}

/** 待删除清单文件。 */
function pendingFile() {
	return path.join(dshHome(), 'copy-workspace-pending.json')
}

/**
 * 会话 id 会被拼进文件路径：只接受单段文件名字符，挡掉分隔符和 ..
 * DSH 的会话 id 是 `session-<uuid>` 或老格式的裸 `<uuid>`。
 * @param id 待检查的值。
 * @returns 能不能安全地当路径段用。
 */
function isSafeSessionId(id) {
	return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)
}

/**
 * 读待删除清单。
 * @returns 会话 id 数组；文件不存在或损坏时返回空数组。
 */
function readPending() {
	try {
		const parsed = JSON.parse(fs.readFileSync(pendingFile(), 'utf8'))
		return Array.isArray(parsed === null || parsed === undefined ? undefined : parsed.ids) ? parsed.ids.filter(isSafeSessionId) : []
	} catch (error) {
		return []
	}
}

/**
 * 写待删除清单（先写临时文件再改名）。
 * @param ids 会话 id 数组。
 */
function writePending(ids) {
	const target = pendingFile()
	const temporary = `${target}.tmp`
	fs.mkdirSync(path.dirname(target), { recursive: true })
	fs.writeFileSync(temporary, JSON.stringify({ ids }, null, 2), 'utf8')
	fs.renameSync(temporary, target)
}

/**
 * 在 sessions/<项目>/<id> 里找会话目录。
 * @param sessionId 会话 id。
 * @returns 目录路径，找不到时 undefined。
 */
function findSessionDir(sessionId) {
	if (!isSafeSessionId(sessionId)) return undefined
	const root = path.join(dshHome(), 'sessions')
	let projects
	try {
		projects = fs.readdirSync(root)
	} catch (error) {
		return undefined
	}
	for (const project of projects) {
		const candidate = path.join(root, project, sessionId)
		try {
			if (fs.statSync(candidate).isDirectory()) return candidate
		} catch (error) {
			/* 没有就是没有 */
		}
	}
	return undefined
}

/**
 * 读待删除队列的展示信息：标题、工作区、大小、创建时间。
 * 磁盘上已经没有的条目直接跳过（它们下次启动时会被清出队列）。
 * @returns 队列条目数组。
 */
function pendingItems() {
	const items = []
	for (const id of readPending()) {
		const dir = findSessionDir(id)
		if (dir === undefined) continue
		let identity
		let title
		try {
			const row = JSON.parse(
				fs.readFileSync(path.join(dshHome(), 'storages', 'session_projcache', 'sessions', `${id}.json`), 'utf8'),
			)
			identity = row === null || row === undefined ? undefined : row.record?.identity
			title = row === null || row === undefined ? undefined : row.record?.rows?.title?.val
		} catch (error) {
			identity = undefined
			title = undefined
		}
		let sizeBytes = 0
		try {
			sizeBytes = fs.statSync(path.join(dir, 'session.v4.jsonl.zstd')).size
		} catch (error) {
			sizeBytes = 0
		}
		const cwd = identity === undefined ? undefined : identity.cwd
		items.push({
			sessionId: id,
			title: typeof title === 'string' ? title : '',
			workspace: typeof cwd === 'string' ? path.basename(cwd) : '',
			createdAt: identity !== undefined && typeof identity.createdAt === 'number' ? identity.createdAt : 0,
			sizeBytes,
		})
	}
	return items
}

/**
 * 启动时清理待删除的会话：解除工作区记账、删日志目录、删投影缓存、清掉归档标记。
 * 仍然活跃的会话留在清单里，下次再试。
 * 记账要在删文件之前解除：删掉目录后头部索引就认不出这个会话了，detach 会落空。
 * @param ctx 插件上下文。
 */
async function cleanupPending(ctx) {
	const ids = readPending()
	if (ids.length === 0) return
	const remaining = []
	for (const id of ids) {
		try {
			const live = ctx.get('sessions')
			if (live !== undefined && live.get(id) !== undefined) {
				remaining.push(id)
				continue
			}
			const registry = ctx.get('workspaceRegistry')
			if (registry !== undefined) {
				for (const workspace of registry.list()) {
					if (!workspace.sessionIds.includes(id)) continue
					try {
						await workspace.detachSession(id)
					} catch (error) {
						ctx.logger.warn(`copy-workspace: 解除 ${id} 的工作区记账失败：${String(error)}`)
					}
				}
			}
			const dir = findSessionDir(id)
			if (dir !== undefined) {
				fs.rmSync(dir, { recursive: true, force: true })
				try {
					fs.rmSync(path.join(dshHome(), 'storages', 'session_projcache', 'sessions', `${id}.json`), { force: true })
				} catch (error) {
					/* 缓存删不掉不影响 */
				}
			}
			if (registry !== undefined) {
				try {
					await registry.unarchiveSession(id)
				} catch (error) {
					ctx.logger.warn(`copy-workspace: 清除 ${id} 的归档标记失败：${String(error)}`)
				}
			}
		} catch (error) {
			ctx.logger.warn(`copy-workspace: 删除 ${id} 失败，留到下次：${String(error)}`)
			remaining.push(id)
		}
	}
	writePending(remaining)
	if (remaining.length === 0) ctx.logger.info('copy-workspace: 待删除清单已清空')
}

export const name = 'copy-workspace'
export const inject = ['tools', 'agents', 'sessionQuery', 'workspaceRegistry', 'agentDefaultModel']

/**
 * @param ctx 插件上下文。
 * @returns 卸载时移除路由与工具。
 */
export function apply(ctx) {
	/* 启动后等工作区注册表就绪，再处理上次留下的待删除清单。 */
	ctx.inject(['workspaceRegistry'], (scoped) => {
		void cleanupPending(scoped).catch((error) => {
			scoped.logger.warn(`copy-workspace: 清理待删除会话失败：${String(error)}`)
		})
	})

	return ctx.effect(() => {
		/* connection 是可选的：没有它就没有网页直连路由，工具仍可用。 */
		const connection = ctx.get('connection')
		if (connection === undefined) ctx.logger.warn('copy-workspace: 没有 connection 服务，页面直连路由未注册')

		const disposeCopy = connection === undefined
			? () => {}
			: connection.fetch.register({
					path: COPY_ROUTE,
					methods: ['POST'],
					requestBody: 'buffered',
					fetch: async (request) => {
						let body
						try {
							body = await request.json()
						} catch (error) {
							return jsonResponse(400, { ok: false, error: '请求体不是合法 JSON' })
						}
						const sessionId = body === null || body === undefined ? undefined : body.sessionId
						const workspaceId = body === null || body === undefined ? undefined : body.workspaceId
						if (typeof sessionId !== 'string' || sessionId === '' || typeof workspaceId !== 'string' || workspaceId === '') {
							return jsonResponse(400, { ok: false, error: '缺少 sessionId 或 workspaceId' })
						}
						try {
							const result = await copySession(ctx, { sessionId, workspaceId, signal: request.signal })
							return jsonResponse(200, { ok: true, ...result })
						} catch (error) {
							return jsonResponse(400, { ok: false, error: error instanceof Error ? error.message : String(error) })
						}
					},
				})

		const disposeDelete = connection === undefined
			? () => {}
			: connection.fetch.register({
					path: DELETE_ROUTE,
					methods: ['POST'],
					requestBody: 'buffered',
					fetch: async (request) => {
						let body
						try {
							body = await request.json()
						} catch (error) {
							return jsonResponse(400, { ok: false, error: '请求体不是合法 JSON' })
						}
						const sessionId = body === null || body === undefined ? undefined : body.sessionId
						if (!isSafeSessionId(sessionId)) {
							return jsonResponse(400, { ok: false, error: '缺少或非法的 sessionId' })
						}
						try {
							await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
						} catch (error) {
							/* 已经归档、或会话不存在都不影响加入清单 */
							ctx.logger.warn(`copy-workspace: 归档 ${sessionId} 失败（继续加入待删除）：${String(error)}`)
						}
						const ids = readPending()
						if (!ids.includes(sessionId)) {
							ids.push(sessionId)
							writePending(ids)
						}
						return jsonResponse(200, { ok: true, sessionId, pending: ids.length })
					},
				})

		/* 用 POST 而不是 GET：/api 通道对外只接受 POST，GET 会拿到空响应。 */
		const disposePending = connection === undefined
			? () => {}
			: connection.fetch.register({
					path: PENDING_ROUTE,
					methods: ['POST'],
					requestBody: 'buffered',
					fetch: async () => jsonResponse(200, { ok: true, items: pendingItems() }),
				})

		const disposeUncancel = connection === undefined
			? () => {}
			: connection.fetch.register({
					path: UNCANCEL_ROUTE,
					methods: ['POST'],
					requestBody: 'buffered',
					fetch: async (request) => {
						let body
						try {
							body = await request.json()
						} catch (error) {
							return jsonResponse(400, { ok: false, error: '请求体不是合法 JSON' })
						}
						const sessionId = body === null || body === undefined ? undefined : body.sessionId
						if (!isSafeSessionId(sessionId)) {
							return jsonResponse(400, { ok: false, error: '缺少或非法的 sessionId' })
						}
						/* 先解除归档，成功了再把它移出队列；否则用户会看到“恢复了”但会话其实还藏着。 */
						try {
							await ctx.workspaceRegistry.unarchiveSession(sessionId)
						} catch (error) {
							return jsonResponse(400, {
								ok: false,
								error: `恢复失败：${error instanceof Error ? error.message : String(error)}`,
							})
						}
						writePending(readPending().filter((id) => id !== sessionId))
						return jsonResponse(200, { ok: true, sessionId })
					},
				})

		const disposeTool = ctx.tools.register({
			name: 'copy_session_to_workspace',
			description:
				'把某个会话已完成的完整历史复制成另一个工作区里的新会话。原会话不变；新会话 id 不同，历史里的旧绝对路径仍是旧路径。',
			parameters: {
				type: 'object',
				properties: {
					sessionId: { type: 'string', description: '源会话 id，例如 session-xxxx' },
					workspaceId: { type: 'string', description: '目标工作区 id' },
				},
				required: ['sessionId', 'workspaceId'],
				additionalProperties: false,
			},
			output: {
				schema: {
					type: 'object',
					properties: {
						sessionId: { type: 'string' },
						workspace: { type: 'string' },
						path: { type: 'string' },
					},
					required: ['sessionId', 'workspace'],
				},
				render: (_args, value) => [
					{ type: 'text', text: `已复制为 ${value.sessionId}，位于「${value.workspace}」` },
				],
			},
			execute: async (args, exec) =>
				copySession(ctx, {
					sessionId: args.sessionId,
					workspaceId: args.workspaceId,
					signal: exec.signal,
				}),
		})

		return () => {
			disposeTool()
			disposeUncancel()
			disposePending()
			disposeDelete()
			disposeCopy()
		}
	}, 'copy-workspace: routes and tool')
}
