/* dsh-plugin-copy-workspace —— 会话行菜单「复制到工作区…」+ 行尾「×」移入待删除 */
window.__ModuleLoader__.load({
	id: "dsh-plugin-copy-workspace",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const react = require("react");
		const h = react.createElement;

		const COPY_ROUTE = "/api/plugin/copy-workspace/copy";
		const DELETE_ROUTE = "/api/plugin/copy-workspace/delete";
		const PENDING_ROUTE = "/api/plugin/copy-workspace/pending";
		const UNCANCEL_ROUTE = "/api/plugin/copy-workspace/uncancel";
		const MENU_SLOT = "sidebar.workspaces.session.menu.item";
		const ROW_SLOT = "sidebar.workspaces.session.row.action";
		const FOOTER_SLOT = "sidebar.footer.action";
		const OVERLAY_SLOT = "shell.overlay";

		const LABEL = "复制到工作区…";
		const COPY_TITLE = "复制会话到工作区";
		const COPY_HINT = "完整历史带过去，生成一个新会话；原来的不动。";
		const EMPTY = "没有其他工作区可复制。先添加一个工作区。";
		const CANCEL = "取消";
		const BUSY = "复制中…";
		const NO_TITLE = "未命名会话";

		const DELETE_TITLE = "移入待删除";
		const DELETE_HINT = "这个会话会立刻归档、从列表里消失；DSH 关闭后，下次启动时从磁盘删除。删除后不可恢复。";
		const DELETE_CONFIRM = "移入待删除";
		const DELETE_DONE = "已加入待删除，关掉 DSH 后清理";
		const DELETE_TIP = "移入待删除（关闭 DSH 后从磁盘删除）";

		const QUEUE_TITLE = "待删除的会话";
		const QUEUE_HINT = "这些会话已经归档。关掉 DSH 后，下次启动时从磁盘删除。点「恢复」会把它移出队列并解除归档。";
		const QUEUE_EMPTY = "队列是空的。用会话行尾的「×」把不要的会话移进来。";
		const QUEUE_TIP = "待删除的会话";

		const CSS = [
			".cws-menu-item{display:flex;align-items:center;gap:8px;width:100%;padding:4px 7px;",
			"border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;",
			"color:var(--dsw-alias-label-primary,#e8e8e8);font:inherit;",
			"font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);",
			"text-align:left;white-space:nowrap;cursor:pointer;}",
			".cws-menu-item svg{flex:none;color:currentColor;}",
			".cws-menu-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}",
			".cws-row-btn{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;",
			"padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#9a9a9a);",
			"cursor:pointer;transition:color .12s,background .12s;}",
			".cws-row-btn:hover{color:var(--dsw-alias-state-error-primary,#e5534b);",
			"background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}",
			".cws-row-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:2px;}",
			".cws-root{position:fixed;inset:0;z-index:80;pointer-events:none;}",
			".cws-backdrop{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;",
			"padding:24px;background:rgba(0,0,0,.3);pointer-events:auto;}",
			".cws-panel{display:flex;flex-direction:column;width:min(440px,100%);max-height:min(76vh,560px);",
			"background:var(--dsw-alias-bg-layer-1,#1e1e20);color:var(--dsw-alias-label-primary,#e8e8e8);",
			"border:.5px solid var(--dsw-alias-border-l2,rgba(127,127,127,.5));border-radius:12px;",
			"box-shadow:0 18px 48px rgba(0,0,0,.32);overflow:hidden;}",
			".cws-head{display:flex;flex-direction:column;gap:4px;padding:16px 18px 10px;}",
			".cws-title{font-size:14px;font-weight:600;line-height:1.3;}",
			".cws-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#9a9a9a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
			".cws-hint{padding:0 18px 8px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#9a9a9a);}",
			".cws-list{display:flex;flex-direction:column;gap:2px;padding:0 8px 8px;overflow:auto;}",
			".cws-row{display:flex;flex-direction:column;gap:2px;align-items:flex-start;width:100%;",
			"padding:8px 10px;border:0;border-radius:8px;background:transparent;color:inherit;",
			"font:inherit;text-align:left;cursor:pointer;}",
			".cws-row:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}",
			".cws-row:disabled{opacity:.5;cursor:default;}",
			".cws-row-title{font-size:13px;line-height:1.35;}",
			".cws-row-path{font-size:11px;line-height:1.35;color:var(--dsw-alias-label-secondary,#9a9a9a);word-break:break-all;}",
			".cws-queue-row{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:8px;}",
			".cws-queue-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}",
			".cws-queue-text{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto;}",
			".cws-queue-text .cws-row-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
			".cws-queue-confirm{display:flex;gap:6px;flex:none;}",
			".cws-empty{margin:0;padding:4px 18px 14px;font-size:12px;color:var(--dsw-alias-label-secondary,#9a9a9a);}",
			".cws-error{padding:0 18px 10px;font-size:12px;line-height:1.45;color:var(--dsw-alias-state-error-primary,#e5534b);}",
			".cws-done{padding:0 18px 10px;font-size:12px;line-height:1.45;color:var(--dsw-alias-state-success-primary,#3fb950);}",
			".cws-foot{display:flex;justify-content:flex-end;gap:8px;padding:10px 14px 14px;",
			"border-top:.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.28));}",
			".cws-btn{padding:5px 12px;border:.5px solid var(--dsw-alias-border-l2,rgba(127,127,127,.5));",
			"border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer;}",
			".cws-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}",
			".cws-btn-danger{border-color:var(--dsw-alias-state-error-primary,#e5534b);",
			"color:var(--dsw-alias-state-error-primary,#e5534b);}",
			".cws-btn-danger:hover{background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#e5534b) 14%, transparent);}",
			".cws-btn:focus-visible,.cws-row:focus-visible,.cws-menu-item:focus-visible{",
			"outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:2px;}",
		].join("");

		function ensureStyles() {
			if (typeof document === "undefined") return;
			if (document.querySelector('style[data-plugin="dsh-plugin-copy-workspace"]') !== null) return;
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-plugin-copy-workspace";
			tag.textContent = CSS;
			document.head.appendChild(tag);
		}

		const inject = ["slots", "workspaces"];

		function apply(ctx) {
			/* 弹窗状态：mode 为 null 时不动。菜单项/行按钮写，浮层里的对话框读。 */
			let state = {
				mode: null,
				sessionId: null,
				title: "",
				targets: [],
				items: [],
				confirmId: null,
				loading: false,
				busy: false,
				busyId: null,
				error: null,
				done: null,
			};
			const listeners = new Set();
			const set = (patch) => {
				state = { ...state, ...patch };
				for (const listener of listeners) listener();
			};
			const subscribe = (listener) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			};

			/* 成功后自动关窗。定时器只留一个，关窗或开新窗时清掉，免得把下一个窗关掉。 */
			let closeTimer;
			const close = () => {
				clearTimeout(closeTimer);
				closeTimer = undefined;
				set({ mode: null, busy: false, busyId: null, error: null, done: null });
			};
			const scheduleClose = (ms) => {
				clearTimeout(closeTimer);
				closeTimer = setTimeout(() => {
					closeTimer = undefined;
					close();
				}, ms);
			};

			const selectTargets = (items, sessionId) => {
				const list = Array.isArray(items) ? items : [];
				const owner = list.find((workspace) => (workspace.sessionIds || []).indexOf(sessionId) !== -1);
				return list
					.filter((workspace) => owner === undefined || workspace.workspaceId !== owner.workspaceId)
					.map((workspace) => ({ id: workspace.workspaceId, title: workspace.title, path: workspace.path }));
			};

			const readItems = () => {
				try {
					const service = ctx.workspaces || (typeof ctx.get === "function" ? ctx.get("workspaces") : undefined);
					const model = service === undefined || service === null ? undefined : service.list;
					const snapshot = model === undefined ? undefined : model.getSnapshot();
					return (snapshot && snapshot.items) || [];
				} catch (error) {
					return [];
				}
			};

			const post = async (url, body) => {
				const response = await fetch(url, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(body),
				});
				let payload;
				try {
					payload = await response.json();
				} catch (error) {
					payload = undefined;
				}
				if (!response.ok || payload === undefined || payload.ok !== true) {
					throw new Error((payload !== undefined && payload.error) || "请求失败（HTTP " + response.status + "）");
				}
				return payload;
			};

			const runCopy = async (workspaceId) => {
				const sessionId = state.sessionId;
				set({ busy: true, busyId: workspaceId, error: null, done: null });
				try {
					const payload = await post(COPY_ROUTE, { sessionId, workspaceId });
					if (state.mode !== "copy" || state.sessionId !== sessionId) return;
					set({ busy: false, busyId: null, done: "已复制到「" + payload.workspace + "」" });
					scheduleClose(1200);
				} catch (error) {
					if (state.mode !== "copy" || state.sessionId !== sessionId) return;
					set({ busy: false, busyId: null, error: String((error && error.message) || error) });
				}
			};

			const runDelete = async () => {
				const sessionId = state.sessionId;
				set({ busy: true, error: null, done: null });
				try {
					await post(DELETE_ROUTE, { sessionId });
					if (state.mode !== "delete" || state.sessionId !== sessionId) return;
					set({ busy: false, done: DELETE_DONE });
					scheduleClose(1400);
				} catch (error) {
					if (state.mode !== "delete" || state.sessionId !== sessionId) return;
					set({ busy: false, error: String((error && error.message) || error) });
				}
			};

			/* 打开待删除队列，拉一次清单。走 POST：/api 通道对 GET 回空响应。 */
			const openQueue = async () => {
				clearTimeout(closeTimer);
				closeTimer = undefined;
				set({ mode: "queue", items: [], confirmId: null, loading: true, error: null, done: null, busy: false, busyId: null });
				try {
					const payload = await post(PENDING_ROUTE, {});
					if (state.mode !== "queue") return;
					set({ items: Array.isArray(payload.items) ? payload.items : [], loading: false });
				} catch (error) {
					if (state.mode !== "queue") return;
					set({ loading: false, error: String((error && error.message) || error) });
				}
			};

			/* 把一条移出队列，顺便解除归档。 */
			const runUncancel = async (sessionId) => {
				set({ error: null, busyId: sessionId });
				try {
					await post(UNCANCEL_ROUTE, { sessionId });
					if (state.mode !== "queue") return;
					set({
						confirmId: null,
						busyId: null,
						items: state.items.filter((item) => item.sessionId !== sessionId),
					});
				} catch (error) {
					if (state.mode !== "queue") return;
					set({ busyId: null, error: String((error && error.message) || error) });
				}
			};

			ctx.effect(() => {
				ensureStyles();
			}, "copy-workspace: styles");

			/* 侧栏底部：待删除队列的入口。 */
			ctx.slots.inject(FOOTER_SLOT, () =>
				ctx.slots.register({ name: FOOTER_SLOT, id: "copy-workspace-queue", order: 100 }, function PendingQueueButton() {
					return h(
						"button",
						{
							type: "button",
							className: "cws-row-btn",
							title: QUEUE_TIP,
							"aria-label": QUEUE_TIP,
							onClick: openQueue,
						},
						h(
							"svg",
							{ viewBox: "0 0 16 16", width: 14, height: 14, "aria-hidden": "true", focusable: "false" },
							h("path", {
								d: "M3.2 4.6h9.6M6.4 4.6V3.5c0-.5.4-.9.9-.9h1.4c.5 0 .9.4.9.9v1.1M4.7 4.6l.5 8.1c0 .5.4.9.9.9h3.8c.5 0 .9-.4.9-.9l.5-8.1",
								fill: "none",
								stroke: "currentColor",
								"stroke-width": 1.4,
								"stroke-linecap": "round",
								"stroke-linejoin": "round",
							}),
						),
					);
				}),
			);

			/* 会话行「...」菜单里的一项。 */
			ctx.slots.inject(MENU_SLOT, () =>
				ctx.slots.register(
					{ name: MENU_SLOT, id: "copy-workspace", order: 320 },
					function CopyWorkspaceMenuItem(props) {
						let closeMenu;
						try {
							if (props !== undefined && typeof props.useMenuOpenState === "function") {
								const pair = props.useMenuOpenState();
								if (Array.isArray(pair) && typeof pair[1] === "function") closeMenu = pair[1];
							}
						} catch (error) {
							closeMenu = undefined;
						}
						let hookItems = null;
						try {
							if (props !== undefined && typeof props.useWorkspaces === "function") {
								const value = props.useWorkspaces((snapshot) => (snapshot && snapshot.items) || []);
								if (Array.isArray(value)) hookItems = value;
							}
						} catch (error) {
							hookItems = null;
						}
						const open = () => {
							clearTimeout(closeTimer);
							closeTimer = undefined;
							if (typeof closeMenu === "function") {
								try {
									closeMenu(false);
								} catch (error) {
									/* 菜单没关也不要紧，弹窗会盖住 */
								}
							}
							const sessionId = props === undefined ? undefined : props.sessionId;
							const items = hookItems !== null && hookItems.length > 0 ? hookItems : readItems();
							set({
								mode: "copy",
								sessionId,
								title: (props !== undefined && props.displayTitle) || "",
								targets: selectTargets(items, sessionId),
								busy: false,
								busyId: null,
								error: null,
								done: null,
							});
						};
						return h(
							"button",
							{ type: "button", role: "menuitem", className: "cws-menu-item", onClick: open },
							h(
								"svg",
								{ viewBox: "0 0 16 16", width: 14, height: 14, "aria-hidden": "true", focusable: "false" },
								h("path", {
									d: "M2.3 5.2L3.4 4L6 4L7.1 5.4L12.5 5.4L13.7 6.6V12.2L12.5 13.2H3.5L2.3 12.2Z",
									fill: "none",
									stroke: "currentColor",
									"stroke-width": 1.45,
									"stroke-linecap": "round",
									"stroke-linejoin": "round",
								}),
								h("path", {
									d: "M1.2 9.2H6.6M5.3 7.9L6.6 9.2L5.3 10.5",
									fill: "none",
									stroke: "currentColor",
									"stroke-width": 1.45,
									"stroke-linecap": "round",
									"stroke-linejoin": "round",
								}),
							),
							h("span", null, LABEL),
						);
					},
				),
			);

			/* 会话行尾的「×」：不调用任何 hook。 */
			ctx.slots.inject(ROW_SLOT, () =>
				ctx.slots.register({ name: ROW_SLOT, id: "copy-workspace-delete", order: 150 }, function DeleteSessionRowButton(props) {
					const open = (event) => {
						if (event && typeof event.stopPropagation === "function") event.stopPropagation();
						clearTimeout(closeTimer);
						closeTimer = undefined;
						set({
							mode: "delete",
							sessionId: props === undefined ? undefined : props.sessionId,
							title: (props !== undefined && props.displayTitle) || "",
							targets: [],
							busy: false,
							busyId: null,
							error: null,
							done: null,
						});
					};
					return h(
						"button",
						{ type: "button", className: "cws-row-btn", title: DELETE_TIP, "aria-label": DELETE_TIP, onClick: open },
						h(
							"svg",
							{ viewBox: "0 0 16 16", width: 13, height: 13, "aria-hidden": "true" },
							h("path", {
								d: "M4 4l8 8M12 4l-8 8",
								fill: "none",
								stroke: "currentColor",
								"stroke-width": 1.5,
								"stroke-linecap": "round",
							}),
						),
					);
				}),
			);

			/* 浮层里的确认框：复制选目标，或确认移入待删除。 */
			ctx.slots.inject(OVERLAY_SLOT, () =>
				ctx.slots.register({ name: OVERLAY_SLOT, id: "copy-workspace-dialog", order: 600 }, function CopyWorkspaceDialog() {
					const [current, setCurrent] = react.useState(state);
					react.useEffect(() => {
						const listener = () => setCurrent(state);
						const off = subscribe(listener);
						listener();
						return off;
					}, []);

					react.useEffect(() => {
						if (current.mode === null) return undefined;
						const onKeyDown = (event) => {
							if (event.key === "Escape" && !state.busy) close();
						};
						document.addEventListener("keydown", onKeyDown, true);
						return () => document.removeEventListener("keydown", onKeyDown, true);
					}, [current.mode]);

					if (current.mode === null) return h("div", { className: "cws-root", style: { display: "none" } });

					if (current.mode === "queue") {
						const size = (bytes) =>
							bytes > 0
								? bytes >= 1048576
									? (bytes / 1048576).toFixed(1) + "MB"
									: Math.max(1, Math.round(bytes / 1024)) + "KB"
								: "大小未知";
						return h(
							"div",
							{ className: "cws-root" },
							h(
								"div",
								{ className: "cws-backdrop", onClick: () => { if (!state.busy) close(); } },
								h(
									"div",
									{
										className: "cws-panel",
										role: "dialog",
										"aria-modal": "true",
										"aria-label": QUEUE_TITLE,
										onClick: (event) => event.stopPropagation(),
									},
									h("div", { className: "cws-head" }, h("div", { className: "cws-title" }, QUEUE_TITLE)),
									h("div", { className: "cws-hint" }, QUEUE_HINT),
									current.loading
										? h("p", { className: "cws-empty" }, "读取中…")
										: current.items.length === 0
											? current.error === null
												? h("p", { className: "cws-empty" }, QUEUE_EMPTY)
												: null
											: h(
													"div",
													{ className: "cws-list" },
													current.items.map((item) =>
														h(
															"div",
															{ key: item.sessionId, className: "cws-queue-row" },
															h(
																"div",
																{ className: "cws-queue-text" },
																h("span", { className: "cws-row-title" }, item.title || NO_TITLE),
																h(
																	"span",
																	{ className: "cws-row-path" },
																	[item.workspace, size(item.sizeBytes)].filter(Boolean).join(" · "),
																),
															),
															current.confirmId === item.sessionId
																? h(
																		"div",
																		{ className: "cws-queue-confirm" },
																		h(
																			"button",
																			{
																				type: "button",
																				className: "cws-btn",
																				disabled: current.busyId !== null,
																				onClick: () => set({ confirmId: null }),
																			},
																			"取消",
																		),
																		h(
																			"button",
																			{
																				type: "button",
																				className: "cws-btn",
																				disabled: current.busyId !== null,
																				onClick: () => runUncancel(item.sessionId),
																			},
																			current.busyId === item.sessionId ? "恢复中…" : "确认恢复",
																		),
																	)
																: h(
																		"button",
																		{
																			type: "button",
																			className: "cws-btn",
																			disabled: current.busyId !== null,
																			onClick: () => set({ confirmId: item.sessionId }),
																		},
																		"恢复",
																	),
														),
													),
												),
									current.error !== null ? h("div", { className: "cws-error" }, current.error) : null,
									h("div", { className: "cws-foot" }, h("button", { type: "button", className: "cws-btn", onClick: close }, "关闭")),
								),
							),
						);
					}

					if (current.mode === "delete") {
						return h(
							"div",
							{ className: "cws-root" },
							h(
								"div",
								{ className: "cws-backdrop", onClick: () => { if (!state.busy) close(); } },
								h(
									"div",
									{
										className: "cws-panel",
										role: "dialog",
										"aria-modal": "true",
										"aria-label": DELETE_TITLE,
										onClick: (event) => event.stopPropagation(),
									},
									h(
										"div",
										{ className: "cws-head" },
										h("div", { className: "cws-title" }, DELETE_TITLE),
										h("div", { className: "cws-sub" }, current.title || NO_TITLE),
									),
									h("div", { className: "cws-hint" }, DELETE_HINT),
									current.done !== null ? h("div", { className: "cws-done" }, current.done) : null,
									current.error !== null ? h("div", { className: "cws-error" }, current.error) : null,
									h(
										"div",
										{ className: "cws-foot" },
										h("button", { type: "button", className: "cws-btn", onClick: close }, CANCEL),
										h(
											"button",
											{
												type: "button",
												className: "cws-btn cws-btn-danger",
												disabled: current.busy || current.done !== null,
												onClick: runDelete,
											},
											DELETE_CONFIRM,
										),
									),
								),
							),
						);
					}

					const busy = current.busy;
					return h(
						"div",
						{ className: "cws-root" },
						h(
							"div",
							{ className: "cws-backdrop", onClick: () => { if (!state.busy) close(); } },
							h(
								"div",
								{
									className: "cws-panel",
									role: "dialog",
									"aria-modal": "true",
									"aria-label": COPY_TITLE,
									onClick: (event) => event.stopPropagation(),
								},
								h(
									"div",
									{ className: "cws-head" },
									h("div", { className: "cws-title" }, COPY_TITLE),
									h("div", { className: "cws-sub" }, current.title || NO_TITLE),
								),
								h("div", { className: "cws-hint" }, COPY_HINT),
								current.targets.length === 0
									? h("p", { className: "cws-empty" }, EMPTY)
									: h(
											"div",
											{ className: "cws-list" },
											current.targets.map((workspace) =>
												h(
													"button",
													{
														key: workspace.id,
														type: "button",
														className: "cws-row",
														disabled: busy || current.done !== null,
														onClick: () => runCopy(workspace.id),
													},
													h("span", { className: "cws-row-title" }, busy && current.busyId === workspace.id ? BUSY : workspace.title),
													h("span", { className: "cws-row-path" }, workspace.path),
												),
											),
										),
								current.done !== null ? h("div", { className: "cws-done" }, current.done) : null,
								current.error !== null ? h("div", { className: "cws-error" }, current.error) : null,
								h(
									"div",
									{ className: "cws-foot" },
									h("button", { type: "button", className: "cws-btn", onClick: close }, CANCEL),
								),
							),
						),
					);
				}),
			);
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	},
});
