class SpinTransition {
	static _MODULE_ID = "spin-transition";
	static _SOCKET_ID = `module.${this._MODULE_ID}`;
	static _SETTINGS_KEY_DURATION = "duration";
	static _SETTINGS_KEY_STEPS = "steps";

	static _pendingSpinOut = null;

	/* -------------------------------------------- */

	static init () {
		this._initHooks();
		this._initConfig();
	}

	static ready () {
		this._initSocket();
		this._initApi();
	}

	static _initSocket () { game.socket.on(this._SOCKET_ID, evt => this._doSocketReceive(evt)); }

	static _initHooks () {
		Hooks.on("getSceneContextOptions", (app, options) => {
			const ixActivate = options.findIndex(it => it.label === "SCENE.Activate");

			const toAdd = {
				label: "Spin Transition",
				icon: "fa-solid fa-rotate",
				visible: li => game.user.isGM && li.dataset.sceneId && !game.scenes.get(li.dataset.sceneId).active,
				onClick: async (evt, li) => {
					await this.doTransition({sceneId: li.dataset.sceneId});
				},
			};

			if (~ixActivate) options.splice(ixActivate + 1, 0, toAdd);
			else options.push(toAdd);

			return options;
		});

		Hooks.on("canvasReady", () => this._doAnimateSpinOut());
	}

	static _initConfig () {
		game.settings.register(
			this._MODULE_ID,
			SpinTransition._SETTINGS_KEY_DURATION,
			{
				name: "Transition duration (ms)",
				hint: "Duration of the spin transition, in milliseconds.",
				scope: "world",
				config: true,
				type: Number,
				default: 500,
				range: {
					min: 100,
					max: 5000,
					step: 100,
				},
			},
		);

		game.settings.register(
			this._MODULE_ID,
			SpinTransition._SETTINGS_KEY_STEPS,
			{
				name: "Animation steps",
				hint: "The number of spins done during the transition.",
				scope: "world",
				config: true,
				type: Number,
				default: 6,
				range: {
					min: 1,
					max: 30,
					step: 1,
				},
			},
		);
	}

	static _initApi () {
		game.modules.get(this._MODULE_ID).api = {
			transition ({sceneId, duration, steps}) {
				return SpinTransition.doTransition({sceneId, duration, steps});
			},
		};
	}

	/* -------------------------------------------- */

	static async doTransition ({sceneId, duration = null, steps = null}) {
		const scene = game.scenes.get(sceneId);
		if (!scene) return ui.notifications.warn(`Scene "${sceneId}" not found!`);

		const gmUserId = game.user.isGM ? null : game.users.activeGM?.id;
		if (!game.user.isGM && !gmUserId) return ui.notifications.warn(`No active GM user!`);

		await this._doSocketSend(
			{
				type: "spin",
				duration: duration ?? game.settings.get(this._MODULE_ID, SpinTransition._SETTINGS_KEY_DURATION),
				steps: steps ?? game.settings.get(this._MODULE_ID, SpinTransition._SETTINGS_KEY_STEPS),
				sceneId,
			},
			{
				isRunOnSelf: true,
			},
		);
		if (game.user.isGM) return scene.activate({viewOptions: {transition: {type: null}}});

		await this._doSocketSend({
			type: "gm-activate-scene",
			userId: gmUserId,
			sceneId,
		});
	}

	static async _doAnimateSpinIn ({duration, steps, sceneId}) {
		if (!canvas.app?.view || !canvas.ready || canvas.loading) return;
		if (sceneId !== canvas.scene?.id && game.scenes.get(sceneId)?.active) return;

		const animation = new Animation(new KeyframeEffect(canvas.app.view, this._getKeyframes({steps}), this._getAnimOptions({duration})), document.timeline);
		animation.play();

		this._pendingSpinOut = {animation, sceneId};
		await animation.finished;

		if (canvas.scene?.id === sceneId) await this._doAnimateSpinOut();
	}

	static async _doAnimateSpinOut () {
		const pending = this._pendingSpinOut;
		if (!pending || canvas.scene?.id !== pending.sceneId) return;

		this._pendingSpinOut = null;

		const {animation} = pending;
		await animation.finished;
		do {
			await new Promise(resolve => canvas.app.renderer.once("postrender", resolve));
		} while (canvas.app.renderer.lastObjectRendered !== canvas.stage || !canvas.ready || canvas.loading || !canvas.root.visible || canvas.transition.visible);

		animation.reverse();

		await animation.finished;

		animation.cancel();
	}

	static async _doSocketSend (evt, {isRunOnSelf = false} = {}) {
		await game.socket.emit(this._SOCKET_ID, evt);
		if (isRunOnSelf) await this._doSocketReceive(evt);
	}

	static async _doSocketReceive ({type, ...rest}) {
		switch (type) {
			case "spin": return this._doAnimateSpinIn({...rest});
			case "gm-activate-scene": return this._doGmActivateScene({...rest});
		}
	}

	static _getKeyframes ({steps}) {
		return [...new Array(steps + 1)].map((_, i) => ({
			transform: `rotate(${i * 360}deg) scale(${((steps - i) / steps).toFixed(3)})`,
			opacity: (steps - i) / steps,
		}));
	}

	static _getAnimOptions ({duration}) { return {duration, iterations: 1, fill: "both"}; }

	static _doGmActivateScene ({userId, sceneId}) {
		if (userId !== game.user.id) return;

		return game.scenes.get(sceneId)?.activate({viewOptions: {transition: {type: null}}});
	}
}

Hooks.once("init", () => SpinTransition.init());
Hooks.once("ready", () => SpinTransition.ready());
