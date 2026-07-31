(() => {
	const t = document.createElement("link").relList;
	if (t && t.supports && t.supports("modulepreload")) return;
	for (const n of document.querySelectorAll('link[rel="modulepreload"]')) s(n);
	new MutationObserver((n) => {
		for (const i of n)
			if (i.type === "childList")
				for (const c of i.addedNodes)
					c.tagName === "LINK" && c.rel === "modulepreload" && s(c);
	}).observe(document, { childList: !0, subtree: !0 });
	function a(n) {
		const i = {};
		return (
			n.integrity && (i.integrity = n.integrity),
			n.referrerPolicy && (i.referrerPolicy = n.referrerPolicy),
			n.crossOrigin === "use-credentials"
				? (i.credentials = "include")
				: n.crossOrigin === "anonymous"
					? (i.credentials = "omit")
					: (i.credentials = "same-origin"),
			i
		);
	}
	function s(n) {
		if (n.ep) return;
		n.ep = !0;
		const i = a(n);
		fetch(n.href, i);
	}
})();
var Mf = { exports: {} },
	Ui = {}; /**
 * @license React
 * react-jsx-runtime.production.js
 *
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
var xx = Symbol.for("react.transitional.element"),
	gx = Symbol.for("react.fragment");
function zf(e, t, a) {
	var s = null;
	if (
		(a !== void 0 && (s = "" + a),
		t.key !== void 0 && (s = "" + t.key),
		"key" in t)
	) {
		a = {};
		for (var n in t) n !== "key" && (a[n] = t[n]);
	} else a = t;
	return (
		(t = a.ref),
		{ $$typeof: xx, type: e, key: s, ref: t !== void 0 ? t : null, props: a }
	);
}
Ui.Fragment = gx;
Ui.jsx = zf;
Ui.jsxs = zf;
Mf.exports = Ui;
var l = Mf.exports,
	Uf = { exports: {} },
	X = {}; /**
 * @license React
 * react.production.js
 *
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
var No = Symbol.for("react.transitional.element"),
	bx = Symbol.for("react.portal"),
	yx = Symbol.for("react.fragment"),
	vx = Symbol.for("react.strict_mode"),
	jx = Symbol.for("react.profiler"),
	Nx = Symbol.for("react.consumer"),
	Sx = Symbol.for("react.context"),
	wx = Symbol.for("react.forward_ref"),
	Ex = Symbol.for("react.suspense"),
	Cx = Symbol.for("react.memo"),
	Lf = Symbol.for("react.lazy"),
	Tx = Symbol.for("react.activity"),
	Lu = Symbol.iterator;
function _x(e) {
	return e === null || typeof e != "object"
		? null
		: ((e = (Lu && e[Lu]) || e["@@iterator"]),
			typeof e == "function" ? e : null);
}
var kf = {
		isMounted: () => !1,
		enqueueForceUpdate: () => {},
		enqueueReplaceState: () => {},
		enqueueSetState: () => {},
	},
	Bf = Object.assign,
	qf = {};
function Zs(e, t, a) {
	(this.props = e),
		(this.context = t),
		(this.refs = qf),
		(this.updater = a || kf);
}
Zs.prototype.isReactComponent = {};
Zs.prototype.setState = function (e, t) {
	if (typeof e != "object" && typeof e != "function" && e != null)
		throw Error(
			"takes an object of state variables to update or a function which returns an object of state variables.",
		);
	this.updater.enqueueSetState(this, e, t, "setState");
};
Zs.prototype.forceUpdate = function (e) {
	this.updater.enqueueForceUpdate(this, e, "forceUpdate");
};
function Hf() {}
Hf.prototype = Zs.prototype;
function So(e, t, a) {
	(this.props = e),
		(this.context = t),
		(this.refs = qf),
		(this.updater = a || kf);
}
var wo = (So.prototype = new Hf());
wo.constructor = So;
Bf(wo, Zs.prototype);
wo.isPureReactComponent = !0;
var ku = Array.isArray;
function xr() {}
var xe = { H: null, A: null, T: null, S: null },
	Yf = Object.prototype.hasOwnProperty;
function Eo(e, t, a) {
	var s = a.ref;
	return {
		$$typeof: No,
		type: e,
		key: t,
		ref: s !== void 0 ? s : null,
		props: a,
	};
}
function Ax(e, t) {
	return Eo(e.type, t, e.props);
}
function Co(e) {
	return typeof e == "object" && e !== null && e.$$typeof === No;
}
function Rx(e) {
	var t = { "=": "=0", ":": "=2" };
	return "$" + e.replace(/[=:]/g, (a) => t[a]);
}
var Bu = /\/+/g;
function Sc(e, t) {
	return typeof e == "object" && e !== null && e.key != null
		? Rx("" + e.key)
		: t.toString(36);
}
function Ox(e) {
	switch (e.status) {
		case "fulfilled":
			return e.value;
		case "rejected":
			throw e.reason;
		default:
			switch (
				(typeof e.status == "string"
					? e.then(xr, xr)
					: ((e.status = "pending"),
						e.then(
							(t) => {
								e.status === "pending" &&
									((e.status = "fulfilled"), (e.value = t));
							},
							(t) => {
								e.status === "pending" &&
									((e.status = "rejected"), (e.reason = t));
							},
						)),
				e.status)
			) {
				case "fulfilled":
					return e.value;
				case "rejected":
					throw e.reason;
			}
	}
	throw e;
}
function ms(e, t, a, s, n) {
	var i = typeof e;
	(i === "undefined" || i === "boolean") && (e = null);
	var c = !1;
	if (e === null) c = !0;
	else
		switch (i) {
			case "bigint":
			case "string":
			case "number":
				c = !0;
				break;
			case "object":
				switch (e.$$typeof) {
					case No:
					case bx:
						c = !0;
						break;
					case Lf:
						return (c = e._init), ms(c(e._payload), t, a, s, n);
				}
		}
	if (c)
		return (
			(n = n(e)),
			(c = s === "" ? "." + Sc(e, 0) : s),
			ku(n)
				? ((a = ""),
					c != null && (a = c.replace(Bu, "$&/") + "/"),
					ms(n, t, a, "", (u) => u))
				: n != null &&
					(Co(n) &&
						(n = Ax(
							n,
							a +
								(n.key == null || (e && e.key === n.key)
									? ""
									: ("" + n.key).replace(Bu, "$&/") + "/") +
								c,
						)),
					t.push(n)),
			1
		);
	c = 0;
	var r = s === "" ? "." : s + ":";
	if (ku(e))
		for (var o = 0; o < e.length; o++)
			(s = e[o]), (i = r + Sc(s, o)), (c += ms(s, t, a, i, n));
	else if (((o = _x(e)), typeof o == "function"))
		for (e = o.call(e), o = 0; !(s = e.next()).done; )
			(s = s.value), (i = r + Sc(s, o++)), (c += ms(s, t, a, i, n));
	else if (i === "object") {
		if (typeof e.then == "function") return ms(Ox(e), t, a, s, n);
		throw (
			((t = String(e)),
			Error(
				"Objects are not valid as a React child (found: " +
					(t === "[object Object]"
						? "object with keys {" + Object.keys(e).join(", ") + "}"
						: t) +
					"). If you meant to render a collection of children, use an array instead.",
			))
		);
	}
	return c;
}
function xn(e, t, a) {
	if (e == null) return e;
	var s = [],
		n = 0;
	return ms(e, s, "", "", (i) => t.call(a, i, n++)), s;
}
function Dx(e) {
	if (e._status === -1) {
		var t = e._result;
		(t = t()),
			t.then(
				(a) => {
					(e._status === 0 || e._status === -1) &&
						((e._status = 1), (e._result = a));
				},
				(a) => {
					(e._status === 0 || e._status === -1) &&
						((e._status = 2), (e._result = a));
				},
			),
			e._status === -1 && ((e._status = 0), (e._result = t));
	}
	if (e._status === 1) return e._result.default;
	throw e._result;
}
var qu =
		typeof reportError == "function"
			? reportError
			: (e) => {
					if (
						typeof window == "object" &&
						typeof window.ErrorEvent == "function"
					) {
						var t = new window.ErrorEvent("error", {
							bubbles: !0,
							cancelable: !0,
							message:
								typeof e == "object" &&
								e !== null &&
								typeof e.message == "string"
									? String(e.message)
									: String(e),
							error: e,
						});
						if (!window.dispatchEvent(t)) return;
					} else if (
						typeof process == "object" &&
						typeof process.emit == "function"
					) {
						process.emit("uncaughtException", e);
						return;
					}
					console.error(e);
				},
	Mx = {
		map: xn,
		forEach: (e, t, a) => {
			xn(
				e,
				function () {
					t.apply(this, arguments);
				},
				a,
			);
		},
		count: (e) => {
			var t = 0;
			return (
				xn(e, () => {
					t++;
				}),
				t
			);
		},
		toArray: (e) => xn(e, (t) => t) || [],
		only: (e) => {
			if (!Co(e))
				throw Error(
					"React.Children.only expected to receive a single React element child.",
				);
			return e;
		},
	};
X.Activity = Tx;
X.Children = Mx;
X.Component = Zs;
X.Fragment = yx;
X.Profiler = jx;
X.PureComponent = So;
X.StrictMode = vx;
X.Suspense = Ex;
X.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE = xe;
X.__COMPILER_RUNTIME = { __proto__: null, c: (e) => xe.H.useMemoCache(e) };
X.cache = (e) =>
	function () {
		return e.apply(null, arguments);
	};
X.cacheSignal = () => null;
X.cloneElement = function (e, t, a) {
	if (e == null)
		throw Error(
			"The argument must be a React element, but you passed " + e + ".",
		);
	var s = Bf({}, e.props),
		n = e.key;
	if (t != null)
		for (i in (t.key !== void 0 && (n = "" + t.key), t))
			!Yf.call(t, i) ||
				i === "key" ||
				i === "__self" ||
				i === "__source" ||
				(i === "ref" && t.ref === void 0) ||
				(s[i] = t[i]);
	var i = arguments.length - 2;
	if (i === 1) s.children = a;
	else if (1 < i) {
		for (var c = Array(i), r = 0; r < i; r++) c[r] = arguments[r + 2];
		s.children = c;
	}
	return Eo(e.type, n, s);
};
X.createContext = (e) => (
	(e = {
		$$typeof: Sx,
		_currentValue: e,
		_currentValue2: e,
		_threadCount: 0,
		Provider: null,
		Consumer: null,
	}),
	(e.Provider = e),
	(e.Consumer = { $$typeof: Nx, _context: e }),
	e
);
X.createElement = function (e, t, a) {
	var s,
		n = {},
		i = null;
	if (t != null)
		for (s in (t.key !== void 0 && (i = "" + t.key), t))
			Yf.call(t, s) &&
				s !== "key" &&
				s !== "__self" &&
				s !== "__source" &&
				(n[s] = t[s]);
	var c = arguments.length - 2;
	if (c === 1) n.children = a;
	else if (1 < c) {
		for (var r = Array(c), o = 0; o < c; o++) r[o] = arguments[o + 2];
		n.children = r;
	}
	if (e && e.defaultProps)
		for (s in ((c = e.defaultProps), c)) n[s] === void 0 && (n[s] = c[s]);
	return Eo(e, i, n);
};
X.createRef = () => ({ current: null });
X.forwardRef = (e) => ({ $$typeof: wx, render: e });
X.isValidElement = Co;
X.lazy = (e) => ({
	$$typeof: Lf,
	_payload: { _status: -1, _result: e },
	_init: Dx,
});
X.memo = (e, t) => ({
	$$typeof: Cx,
	type: e,
	compare: t === void 0 ? null : t,
});
X.startTransition = (e) => {
	var t = xe.T,
		a = {};
	xe.T = a;
	try {
		var s = e(),
			n = xe.S;
		n !== null && n(a, s),
			typeof s == "object" &&
				s !== null &&
				typeof s.then == "function" &&
				s.then(xr, qu);
	} catch (i) {
		qu(i);
	} finally {
		t !== null && a.types !== null && (t.types = a.types), (xe.T = t);
	}
};
X.unstable_useCacheRefresh = () => xe.H.useCacheRefresh();
X.use = (e) => xe.H.use(e);
X.useActionState = (e, t, a) => xe.H.useActionState(e, t, a);
X.useCallback = (e, t) => xe.H.useCallback(e, t);
X.useContext = (e) => xe.H.useContext(e);
X.useDebugValue = () => {};
X.useDeferredValue = (e, t) => xe.H.useDeferredValue(e, t);
X.useEffect = (e, t) => xe.H.useEffect(e, t);
X.useEffectEvent = (e) => xe.H.useEffectEvent(e);
X.useId = () => xe.H.useId();
X.useImperativeHandle = (e, t, a) => xe.H.useImperativeHandle(e, t, a);
X.useInsertionEffect = (e, t) => xe.H.useInsertionEffect(e, t);
X.useLayoutEffect = (e, t) => xe.H.useLayoutEffect(e, t);
X.useMemo = (e, t) => xe.H.useMemo(e, t);
X.useOptimistic = (e, t) => xe.H.useOptimistic(e, t);
X.useReducer = (e, t, a) => xe.H.useReducer(e, t, a);
X.useRef = (e) => xe.H.useRef(e);
X.useState = (e) => xe.H.useState(e);
X.useSyncExternalStore = (e, t, a) => xe.H.useSyncExternalStore(e, t, a);
X.useTransition = () => xe.H.useTransition();
X.version = "19.2.8";
Uf.exports = X;
var f = Uf.exports,
	Gf = { exports: {} },
	Li = {},
	Vf = { exports: {} },
	Qf = {}; /**
 * @license React
 * scheduler.production.js
 *
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
((e) => {
	function t(U, _) {
		var k = U.length;
		U.push(_);
		for (; 0 < k; ) {
			var V = (k - 1) >>> 1,
				M = U[V];
			if (0 < n(M, _)) (U[V] = _), (U[k] = M), (k = V);
			else break;
		}
	}
	function a(U) {
		return U.length === 0 ? null : U[0];
	}
	function s(U) {
		if (U.length === 0) return null;
		var _ = U[0],
			k = U.pop();
		if (k !== _) {
			U[0] = k;
			for (var V = 0, M = U.length, K = M >>> 1; V < K; ) {
				var ne = 2 * (V + 1) - 1,
					ae = U[ne],
					fe = ne + 1,
					Ye = U[fe];
				if (0 > n(ae, k))
					fe < M && 0 > n(Ye, ae)
						? ((U[V] = Ye), (U[fe] = k), (V = fe))
						: ((U[V] = ae), (U[ne] = k), (V = ne));
				else if (fe < M && 0 > n(Ye, k)) (U[V] = Ye), (U[fe] = k), (V = fe);
				else break;
			}
		}
		return _;
	}
	function n(U, _) {
		var k = U.sortIndex - _.sortIndex;
		return k !== 0 ? k : U.id - _.id;
	}
	if (
		((e.unstable_now = void 0),
		typeof performance == "object" && typeof performance.now == "function")
	) {
		var i = performance;
		e.unstable_now = () => i.now();
	} else {
		var c = Date,
			r = c.now();
		e.unstable_now = () => c.now() - r;
	}
	var o = [],
		u = [],
		h = 1,
		m = null,
		x = 3,
		g = !1,
		N = !1,
		E = !1,
		j = !1,
		d = typeof setTimeout == "function" ? setTimeout : null,
		p = typeof clearTimeout == "function" ? clearTimeout : null,
		b = typeof setImmediate < "u" ? setImmediate : null;
	function v(U) {
		for (var _ = a(u); _ !== null; ) {
			if (_.callback === null) s(u);
			else if (_.startTime <= U)
				s(u), (_.sortIndex = _.expirationTime), t(o, _);
			else break;
			_ = a(u);
		}
	}
	function R(U) {
		if (((E = !1), v(U), !N))
			if (a(o) !== null) (N = !0), T || ((T = !0), w());
			else {
				var _ = a(u);
				_ !== null && Q(R, _.startTime - U);
			}
	}
	var T = !1,
		D = -1,
		L = 5,
		S = -1;
	function z() {
		return j ? !0 : !(e.unstable_now() - S < L);
	}
	function H() {
		if (((j = !1), T)) {
			var U = e.unstable_now();
			S = U;
			var _ = !0;
			try {
				e: {
					(N = !1), E && ((E = !1), p(D), (D = -1)), (g = !0);
					var k = x;
					try {
						t: {
							for (
								v(U), m = a(o);
								m !== null && !(m.expirationTime > U && z());
							) {
								var V = m.callback;
								if (typeof V == "function") {
									(m.callback = null), (x = m.priorityLevel);
									var M = V(m.expirationTime <= U);
									if (((U = e.unstable_now()), typeof M == "function")) {
										(m.callback = M), v(U), (_ = !0);
										break t;
									}
									m === a(o) && s(o), v(U);
								} else s(o);
								m = a(o);
							}
							if (m !== null) _ = !0;
							else {
								var K = a(u);
								K !== null && Q(R, K.startTime - U), (_ = !1);
							}
						}
						break e;
					} finally {
						(m = null), (x = k), (g = !1);
					}
					_ = void 0;
				}
			} finally {
				_ ? w() : (T = !1);
			}
		}
	}
	var w;
	if (typeof b == "function")
		w = () => {
			b(H);
		};
	else if (typeof MessageChannel < "u") {
		var Y = new MessageChannel(),
			q = Y.port2;
		(Y.port1.onmessage = H),
			(w = () => {
				q.postMessage(null);
			});
	} else
		w = () => {
			d(H, 0);
		};
	function Q(U, _) {
		D = d(() => {
			U(e.unstable_now());
		}, _);
	}
	(e.unstable_IdlePriority = 5),
		(e.unstable_ImmediatePriority = 1),
		(e.unstable_LowPriority = 4),
		(e.unstable_NormalPriority = 3),
		(e.unstable_Profiling = null),
		(e.unstable_UserBlockingPriority = 2),
		(e.unstable_cancelCallback = (U) => {
			U.callback = null;
		}),
		(e.unstable_forceFrameRate = (U) => {
			0 > U || 125 < U
				? console.error(
						"forceFrameRate takes a positive int between 0 and 125, forcing frame rates higher than 125 fps is not supported",
					)
				: (L = 0 < U ? Math.floor(1e3 / U) : 5);
		}),
		(e.unstable_getCurrentPriorityLevel = () => x),
		(e.unstable_next = (U) => {
			switch (x) {
				case 1:
				case 2:
				case 3: {
					var _ = 3;
					break;
				}
				default:
					_ = x;
			}
			var k = x;
			x = _;
			try {
				return U();
			} finally {
				x = k;
			}
		}),
		(e.unstable_requestPaint = () => {
			j = !0;
		}),
		(e.unstable_runWithPriority = (U, _) => {
			switch (U) {
				case 1:
				case 2:
				case 3:
				case 4:
				case 5:
					break;
				default:
					U = 3;
			}
			var k = x;
			x = U;
			try {
				return _();
			} finally {
				x = k;
			}
		}),
		(e.unstable_scheduleCallback = (U, _, k) => {
			var V = e.unstable_now();
			switch (
				(typeof k == "object" && k !== null
					? ((k = k.delay), (k = typeof k == "number" && 0 < k ? V + k : V))
					: (k = V),
				U)
			) {
				case 1: {
					var M = -1;
					break;
				}
				case 2:
					M = 250;
					break;
				case 5:
					M = 1073741823;
					break;
				case 4:
					M = 1e4;
					break;
				default:
					M = 5e3;
			}
			return (
				(M = k + M),
				(U = {
					id: h++,
					callback: _,
					priorityLevel: U,
					startTime: k,
					expirationTime: M,
					sortIndex: -1,
				}),
				k > V
					? ((U.sortIndex = k),
						t(u, U),
						a(o) === null &&
							U === a(u) &&
							(E ? (p(D), (D = -1)) : (E = !0), Q(R, k - V)))
					: ((U.sortIndex = M),
						t(o, U),
						N || g || ((N = !0), T || ((T = !0), w()))),
				U
			);
		}),
		(e.unstable_shouldYield = z),
		(e.unstable_wrapCallback = (U) => {
			var _ = x;
			return function () {
				var k = x;
				x = _;
				try {
					return U.apply(this, arguments);
				} finally {
					x = k;
				}
			};
		});
})(Qf);
Vf.exports = Qf;
var zx = Vf.exports,
	Xf = { exports: {} },
	Xe = {}; /**
 * @license React
 * react-dom.production.js
 *
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
var Ux = f;
function Zf(e) {
	var t = "https://react.dev/errors/" + e;
	if (1 < arguments.length) {
		t += "?args[]=" + encodeURIComponent(arguments[1]);
		for (var a = 2; a < arguments.length; a++)
			t += "&args[]=" + encodeURIComponent(arguments[a]);
	}
	return (
		"Minified React error #" +
		e +
		"; visit " +
		t +
		" for the full message or use the non-minified dev environment for full errors and additional helpful warnings."
	);
}
function fa() {}
var Qe = {
		d: {
			f: fa,
			r: () => {
				throw Error(Zf(522));
			},
			D: fa,
			C: fa,
			L: fa,
			m: fa,
			X: fa,
			S: fa,
			M: fa,
		},
		p: 0,
		findDOMNode: null,
	},
	Lx = Symbol.for("react.portal");
function kx(e, t, a) {
	var s = 3 < arguments.length && arguments[3] !== void 0 ? arguments[3] : null;
	return {
		$$typeof: Lx,
		key: s == null ? null : "" + s,
		children: e,
		containerInfo: t,
		implementation: a,
	};
}
var Nl = Ux.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
function ki(e, t) {
	if (e === "font") return "";
	if (typeof t == "string") return t === "use-credentials" ? t : "";
}
Xe.__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE = Qe;
Xe.createPortal = function (e, t) {
	var a = 2 < arguments.length && arguments[2] !== void 0 ? arguments[2] : null;
	if (!t || (t.nodeType !== 1 && t.nodeType !== 9 && t.nodeType !== 11))
		throw Error(Zf(299));
	return kx(e, t, null, a);
};
Xe.flushSync = (e) => {
	var t = Nl.T,
		a = Qe.p;
	try {
		if (((Nl.T = null), (Qe.p = 2), e)) return e();
	} finally {
		(Nl.T = t), (Qe.p = a), Qe.d.f();
	}
};
Xe.preconnect = (e, t) => {
	typeof e == "string" &&
		(t
			? ((t = t.crossOrigin),
				(t =
					typeof t == "string" ? (t === "use-credentials" ? t : "") : void 0))
			: (t = null),
		Qe.d.C(e, t));
};
Xe.prefetchDNS = (e) => {
	typeof e == "string" && Qe.d.D(e);
};
Xe.preinit = (e, t) => {
	if (typeof e == "string" && t && typeof t.as == "string") {
		var a = t.as,
			s = ki(a, t.crossOrigin),
			n = typeof t.integrity == "string" ? t.integrity : void 0,
			i = typeof t.fetchPriority == "string" ? t.fetchPriority : void 0;
		a === "style"
			? Qe.d.S(e, typeof t.precedence == "string" ? t.precedence : void 0, {
					crossOrigin: s,
					integrity: n,
					fetchPriority: i,
				})
			: a === "script" &&
				Qe.d.X(e, {
					crossOrigin: s,
					integrity: n,
					fetchPriority: i,
					nonce: typeof t.nonce == "string" ? t.nonce : void 0,
				});
	}
};
Xe.preinitModule = (e, t) => {
	if (typeof e == "string")
		if (typeof t == "object" && t !== null) {
			if (t.as == null || t.as === "script") {
				var a = ki(t.as, t.crossOrigin);
				Qe.d.M(e, {
					crossOrigin: a,
					integrity: typeof t.integrity == "string" ? t.integrity : void 0,
					nonce: typeof t.nonce == "string" ? t.nonce : void 0,
				});
			}
		} else t == null && Qe.d.M(e);
};
Xe.preload = (e, t) => {
	if (
		typeof e == "string" &&
		typeof t == "object" &&
		t !== null &&
		typeof t.as == "string"
	) {
		var a = t.as,
			s = ki(a, t.crossOrigin);
		Qe.d.L(e, a, {
			crossOrigin: s,
			integrity: typeof t.integrity == "string" ? t.integrity : void 0,
			nonce: typeof t.nonce == "string" ? t.nonce : void 0,
			type: typeof t.type == "string" ? t.type : void 0,
			fetchPriority:
				typeof t.fetchPriority == "string" ? t.fetchPriority : void 0,
			referrerPolicy:
				typeof t.referrerPolicy == "string" ? t.referrerPolicy : void 0,
			imageSrcSet: typeof t.imageSrcSet == "string" ? t.imageSrcSet : void 0,
			imageSizes: typeof t.imageSizes == "string" ? t.imageSizes : void 0,
			media: typeof t.media == "string" ? t.media : void 0,
		});
	}
};
Xe.preloadModule = (e, t) => {
	if (typeof e == "string")
		if (t) {
			var a = ki(t.as, t.crossOrigin);
			Qe.d.m(e, {
				as: typeof t.as == "string" && t.as !== "script" ? t.as : void 0,
				crossOrigin: a,
				integrity: typeof t.integrity == "string" ? t.integrity : void 0,
			});
		} else Qe.d.m(e);
};
Xe.requestFormReset = (e) => {
	Qe.d.r(e);
};
Xe.unstable_batchedUpdates = (e, t) => e(t);
Xe.useFormState = (e, t, a) => Nl.H.useFormState(e, t, a);
Xe.useFormStatus = () => Nl.H.useHostTransitionStatus();
Xe.version = "19.2.8";
function $f() {
	if (
		!(
			typeof __REACT_DEVTOOLS_GLOBAL_HOOK__ > "u" ||
			typeof __REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE != "function"
		)
	)
		try {
			__REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE($f);
		} catch (e) {
			console.error(e);
		}
}
$f(), (Xf.exports = Xe);
var Bx = Xf.exports; /**
 * @license React
 * react-dom-client.production.js
 *
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
var Oe = zx,
	Kf = f,
	qx = Bx;
function A(e) {
	var t = "https://react.dev/errors/" + e;
	if (1 < arguments.length) {
		t += "?args[]=" + encodeURIComponent(arguments[1]);
		for (var a = 2; a < arguments.length; a++)
			t += "&args[]=" + encodeURIComponent(arguments[a]);
	}
	return (
		"Minified React error #" +
		e +
		"; visit " +
		t +
		" for the full message or use the non-minified dev environment for full errors and additional helpful warnings."
	);
}
function Jf(e) {
	return !(!e || (e.nodeType !== 1 && e.nodeType !== 9 && e.nodeType !== 11));
}
function Wl(e) {
	var t = e,
		a = e;
	if (e.alternate) for (; t.return; ) t = t.return;
	else {
		e = t;
		do (t = e), t.flags & 4098 && (a = t.return), (e = t.return);
		while (e);
	}
	return t.tag === 3 ? a : null;
}
function Ff(e) {
	if (e.tag === 13) {
		var t = e.memoizedState;
		if (
			(t === null && ((e = e.alternate), e !== null && (t = e.memoizedState)),
			t !== null)
		)
			return t.dehydrated;
	}
	return null;
}
function Wf(e) {
	if (e.tag === 31) {
		var t = e.memoizedState;
		if (
			(t === null && ((e = e.alternate), e !== null && (t = e.memoizedState)),
			t !== null)
		)
			return t.dehydrated;
	}
	return null;
}
function Hu(e) {
	if (Wl(e) !== e) throw Error(A(188));
}
function Hx(e) {
	var t = e.alternate;
	if (!t) {
		if (((t = Wl(e)), t === null)) throw Error(A(188));
		return t !== e ? null : e;
	}
	for (var a = e, s = t; ; ) {
		var n = a.return;
		if (n === null) break;
		var i = n.alternate;
		if (i === null) {
			if (((s = n.return), s !== null)) {
				a = s;
				continue;
			}
			break;
		}
		if (n.child === i.child) {
			for (i = n.child; i; ) {
				if (i === a) return Hu(n), e;
				if (i === s) return Hu(n), t;
				i = i.sibling;
			}
			throw Error(A(188));
		}
		if (a.return !== s.return) (a = n), (s = i);
		else {
			for (var c = !1, r = n.child; r; ) {
				if (r === a) {
					(c = !0), (a = n), (s = i);
					break;
				}
				if (r === s) {
					(c = !0), (s = n), (a = i);
					break;
				}
				r = r.sibling;
			}
			if (!c) {
				for (r = i.child; r; ) {
					if (r === a) {
						(c = !0), (a = i), (s = n);
						break;
					}
					if (r === s) {
						(c = !0), (s = i), (a = n);
						break;
					}
					r = r.sibling;
				}
				if (!c) throw Error(A(189));
			}
		}
		if (a.alternate !== s) throw Error(A(190));
	}
	if (a.tag !== 3) throw Error(A(188));
	return a.stateNode.current === a ? e : t;
}
function Pf(e) {
	var t = e.tag;
	if (t === 5 || t === 26 || t === 27 || t === 6) return e;
	for (e = e.child; e !== null; ) {
		if (((t = Pf(e)), t !== null)) return t;
		e = e.sibling;
	}
	return null;
}
var ge = Object.assign,
	Yx = Symbol.for("react.element"),
	gn = Symbol.for("react.transitional.element"),
	xl = Symbol.for("react.portal"),
	xs = Symbol.for("react.fragment"),
	If = Symbol.for("react.strict_mode"),
	gr = Symbol.for("react.profiler"),
	em = Symbol.for("react.consumer"),
	Ft = Symbol.for("react.context"),
	To = Symbol.for("react.forward_ref"),
	br = Symbol.for("react.suspense"),
	yr = Symbol.for("react.suspense_list"),
	_o = Symbol.for("react.memo"),
	ha = Symbol.for("react.lazy"),
	vr = Symbol.for("react.activity"),
	Gx = Symbol.for("react.memo_cache_sentinel"),
	Yu = Symbol.iterator;
function cl(e) {
	return e === null || typeof e != "object"
		? null
		: ((e = (Yu && e[Yu]) || e["@@iterator"]),
			typeof e == "function" ? e : null);
}
var Vx = Symbol.for("react.client.reference");
function jr(e) {
	if (e == null) return null;
	if (typeof e == "function")
		return e.$$typeof === Vx ? null : e.displayName || e.name || null;
	if (typeof e == "string") return e;
	switch (e) {
		case xs:
			return "Fragment";
		case gr:
			return "Profiler";
		case If:
			return "StrictMode";
		case br:
			return "Suspense";
		case yr:
			return "SuspenseList";
		case vr:
			return "Activity";
	}
	if (typeof e == "object")
		switch (e.$$typeof) {
			case xl:
				return "Portal";
			case Ft:
				return e.displayName || "Context";
			case em:
				return (e._context.displayName || "Context") + ".Consumer";
			case To: {
				var t = e.render;
				return (
					(e = e.displayName),
					e ||
						((e = t.displayName || t.name || ""),
						(e = e !== "" ? "ForwardRef(" + e + ")" : "ForwardRef")),
					e
				);
			}
			case _o:
				return (
					(t = e.displayName || null), t !== null ? t : jr(e.type) || "Memo"
				);
			case ha:
				(t = e._payload), (e = e._init);
				try {
					return jr(e(t));
				} catch {}
		}
	return null;
}
var gl = Array.isArray,
	G = Kf.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,
	te = qx.__DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,
	$a = { pending: !1, data: null, method: null, action: null },
	Nr = [],
	gs = -1;
function Ht(e) {
	return { current: e };
}
function ze(e) {
	0 > gs || ((e.current = Nr[gs]), (Nr[gs] = null), gs--);
}
function de(e, t) {
	gs++, (Nr[gs] = e.current), (e.current = t);
}
var Lt = Ht(null),
	Ll = Ht(null),
	Ea = Ht(null),
	li = Ht(null);
function ni(e, t) {
	switch ((de(Ea, t), de(Ll, e), de(Lt, null), t.nodeType)) {
		case 9:
		case 11:
			e = (e = t.documentElement) && (e = e.namespaceURI) ? $d(e) : 0;
			break;
		default:
			if (((e = t.tagName), (t = t.namespaceURI))) (t = $d(t)), (e = vp(t, e));
			else
				switch (e) {
					case "svg":
						e = 1;
						break;
					case "math":
						e = 2;
						break;
					default:
						e = 0;
				}
	}
	ze(Lt), de(Lt, e);
}
function Us() {
	ze(Lt), ze(Ll), ze(Ea);
}
function Sr(e) {
	e.memoizedState !== null && de(li, e);
	var t = Lt.current,
		a = vp(t, e.type);
	t !== a && (de(Ll, e), de(Lt, a));
}
function ii(e) {
	Ll.current === e && (ze(Lt), ze(Ll)),
		li.current === e && (ze(li), ($l._currentValue = $a));
}
var wc, Gu;
function Va(e) {
	if (wc === void 0)
		try {
			throw Error();
		} catch (a) {
			var t = a.stack.trim().match(/\n( *(at )?)/);
			(wc = (t && t[1]) || ""),
				(Gu =
					-1 <
					a.stack.indexOf(`
    at`)
						? " (<anonymous>)"
						: -1 < a.stack.indexOf("@")
							? "@unknown:0:0"
							: "");
		}
	return (
		`
` +
		wc +
		e +
		Gu
	);
}
var Ec = !1;
function Cc(e, t) {
	if (!e || Ec) return "";
	Ec = !0;
	var a = Error.prepareStackTrace;
	Error.prepareStackTrace = void 0;
	try {
		var s = {
			DetermineComponentFrameRoot: () => {
				try {
					if (t) {
						var m = () => {
							throw Error();
						};
						if (
							(Object.defineProperty(m.prototype, "props", {
								set: () => {
									throw Error();
								},
							}),
							typeof Reflect == "object" && Reflect.construct)
						) {
							try {
								Reflect.construct(m, []);
							} catch (g) {
								var x = g;
							}
							Reflect.construct(e, [], m);
						} else {
							try {
								m.call();
							} catch (g) {
								x = g;
							}
							e.call(m.prototype);
						}
					} else {
						try {
							throw Error();
						} catch (g) {
							x = g;
						}
						(m = e()) && typeof m.catch == "function" && m.catch(() => {});
					}
				} catch (g) {
					if (g && x && typeof g.stack == "string") return [g.stack, x.stack];
				}
				return [null, null];
			},
		};
		s.DetermineComponentFrameRoot.displayName = "DetermineComponentFrameRoot";
		var n = Object.getOwnPropertyDescriptor(
			s.DetermineComponentFrameRoot,
			"name",
		);
		n &&
			n.configurable &&
			Object.defineProperty(s.DetermineComponentFrameRoot, "name", {
				value: "DetermineComponentFrameRoot",
			});
		var i = s.DetermineComponentFrameRoot(),
			c = i[0],
			r = i[1];
		if (c && r) {
			var o = c.split(`
`),
				u = r.split(`
`);
			for (
				n = s = 0;
				s < o.length && !o[s].includes("DetermineComponentFrameRoot");
			)
				s++;
			for (; n < u.length && !u[n].includes("DetermineComponentFrameRoot"); )
				n++;
			if (s === o.length || n === u.length)
				for (
					s = o.length - 1, n = u.length - 1;
					1 <= s && 0 <= n && o[s] !== u[n];
				)
					n--;
			for (; 1 <= s && 0 <= n; s--, n--)
				if (o[s] !== u[n]) {
					if (s !== 1 || n !== 1)
						do
							if ((s--, n--, 0 > n || o[s] !== u[n])) {
								var h =
									`
` + o[s].replace(" at new ", " at ");
								return (
									e.displayName &&
										h.includes("<anonymous>") &&
										(h = h.replace("<anonymous>", e.displayName)),
									h
								);
							}
						while (1 <= s && 0 <= n);
					break;
				}
		}
	} finally {
		(Ec = !1), (Error.prepareStackTrace = a);
	}
	return (a = e ? e.displayName || e.name : "") ? Va(a) : "";
}
function Qx(e, t) {
	switch (e.tag) {
		case 26:
		case 27:
		case 5:
			return Va(e.type);
		case 16:
			return Va("Lazy");
		case 13:
			return e.child !== t && t !== null
				? Va("Suspense Fallback")
				: Va("Suspense");
		case 19:
			return Va("SuspenseList");
		case 0:
		case 15:
			return Cc(e.type, !1);
		case 11:
			return Cc(e.type.render, !1);
		case 1:
			return Cc(e.type, !0);
		case 31:
			return Va("Activity");
		default:
			return "";
	}
}
function Vu(e) {
	try {
		var t = "",
			a = null;
		do (t += Qx(e, a)), (a = e), (e = e.return);
		while (e);
		return t;
	} catch (s) {
		return (
			`
Error generating stack: ` +
			s.message +
			`
` +
			s.stack
		);
	}
}
var wr = Object.prototype.hasOwnProperty,
	Ao = Oe.unstable_scheduleCallback,
	Tc = Oe.unstable_cancelCallback,
	Xx = Oe.unstable_shouldYield,
	Zx = Oe.unstable_requestPaint,
	lt = Oe.unstable_now,
	$x = Oe.unstable_getCurrentPriorityLevel,
	tm = Oe.unstable_ImmediatePriority,
	am = Oe.unstable_UserBlockingPriority,
	ci = Oe.unstable_NormalPriority,
	Kx = Oe.unstable_LowPriority,
	sm = Oe.unstable_IdlePriority,
	Jx = Oe.log,
	Fx = Oe.unstable_setDisableYieldValue,
	Pl = null,
	nt = null;
function va(e) {
	if (
		(typeof Jx == "function" && Fx(e),
		nt && typeof nt.setStrictMode == "function")
	)
		try {
			nt.setStrictMode(Pl, e);
		} catch {}
}
var it = Math.clz32 ? Math.clz32 : Ix,
	Wx = Math.log,
	Px = Math.LN2;
function Ix(e) {
	return (e >>>= 0), e === 0 ? 32 : (31 - ((Wx(e) / Px) | 0)) | 0;
}
var bn = 256,
	yn = 262144,
	vn = 4194304;
function Qa(e) {
	var t = e & 42;
	if (t !== 0) return t;
	switch (e & -e) {
		case 1:
			return 1;
		case 2:
			return 2;
		case 4:
			return 4;
		case 8:
			return 8;
		case 16:
			return 16;
		case 32:
			return 32;
		case 64:
			return 64;
		case 128:
			return 128;
		case 256:
		case 512:
		case 1024:
		case 2048:
		case 4096:
		case 8192:
		case 16384:
		case 32768:
		case 65536:
		case 131072:
			return e & 261888;
		case 262144:
		case 524288:
		case 1048576:
		case 2097152:
			return e & 3932160;
		case 4194304:
		case 8388608:
		case 16777216:
		case 33554432:
			return e & 62914560;
		case 67108864:
			return 67108864;
		case 134217728:
			return 134217728;
		case 268435456:
			return 268435456;
		case 536870912:
			return 536870912;
		case 1073741824:
			return 0;
		default:
			return e;
	}
}
function Bi(e, t, a) {
	var s = e.pendingLanes;
	if (s === 0) return 0;
	var n = 0,
		i = e.suspendedLanes,
		c = e.pingedLanes;
	e = e.warmLanes;
	var r = s & 134217727;
	return (
		r !== 0
			? ((s = r & ~i),
				s !== 0
					? (n = Qa(s))
					: ((c &= r),
						c !== 0
							? (n = Qa(c))
							: a || ((a = r & ~e), a !== 0 && (n = Qa(a)))))
			: ((r = s & ~i),
				r !== 0
					? (n = Qa(r))
					: c !== 0
						? (n = Qa(c))
						: a || ((a = s & ~e), a !== 0 && (n = Qa(a)))),
		n === 0
			? 0
			: t !== 0 &&
					t !== n &&
					!(t & i) &&
					((i = n & -n),
					(a = t & -t),
					i >= a || (i === 32 && (a & 4194048) !== 0))
				? t
				: n
	);
}
function Il(e, t) {
	return (e.pendingLanes & ~(e.suspendedLanes & ~e.pingedLanes) & t) === 0;
}
function eg(e, t) {
	switch (e) {
		case 1:
		case 2:
		case 4:
		case 8:
		case 64:
			return t + 250;
		case 16:
		case 32:
		case 128:
		case 256:
		case 512:
		case 1024:
		case 2048:
		case 4096:
		case 8192:
		case 16384:
		case 32768:
		case 65536:
		case 131072:
		case 262144:
		case 524288:
		case 1048576:
		case 2097152:
			return t + 5e3;
		case 4194304:
		case 8388608:
		case 16777216:
		case 33554432:
			return -1;
		case 67108864:
		case 134217728:
		case 268435456:
		case 536870912:
		case 1073741824:
			return -1;
		default:
			return -1;
	}
}
function lm() {
	var e = vn;
	return (vn <<= 1), !(vn & 62914560) && (vn = 4194304), e;
}
function _c(e) {
	for (var t = [], a = 0; 31 > a; a++) t.push(e);
	return t;
}
function en(e, t) {
	(e.pendingLanes |= t),
		t !== 268435456 &&
			((e.suspendedLanes = 0), (e.pingedLanes = 0), (e.warmLanes = 0));
}
function tg(e, t, a, s, n, i) {
	var c = e.pendingLanes;
	(e.pendingLanes = a),
		(e.suspendedLanes = 0),
		(e.pingedLanes = 0),
		(e.warmLanes = 0),
		(e.expiredLanes &= a),
		(e.entangledLanes &= a),
		(e.errorRecoveryDisabledLanes &= a),
		(e.shellSuspendCounter = 0);
	var r = e.entanglements,
		o = e.expirationTimes,
		u = e.hiddenUpdates;
	for (a = c & ~a; 0 < a; ) {
		var h = 31 - it(a),
			m = 1 << h;
		(r[h] = 0), (o[h] = -1);
		var x = u[h];
		if (x !== null)
			for (u[h] = null, h = 0; h < x.length; h++) {
				var g = x[h];
				g !== null && (g.lane &= -536870913);
			}
		a &= ~m;
	}
	s !== 0 && nm(e, s, 0),
		i !== 0 && n === 0 && e.tag !== 0 && (e.suspendedLanes |= i & ~(c & ~t));
}
function nm(e, t, a) {
	(e.pendingLanes |= t), (e.suspendedLanes &= ~t);
	var s = 31 - it(t);
	(e.entangledLanes |= t),
		(e.entanglements[s] = e.entanglements[s] | 1073741824 | (a & 261930));
}
function im(e, t) {
	var a = (e.entangledLanes |= t);
	for (e = e.entanglements; a; ) {
		var s = 31 - it(a),
			n = 1 << s;
		(n & t) | (e[s] & t) && (e[s] |= t), (a &= ~n);
	}
}
function cm(e, t) {
	var a = t & -t;
	return (a = a & 42 ? 1 : Ro(a)), a & (e.suspendedLanes | t) ? 0 : a;
}
function Ro(e) {
	switch (e) {
		case 2:
			e = 1;
			break;
		case 8:
			e = 4;
			break;
		case 32:
			e = 16;
			break;
		case 256:
		case 512:
		case 1024:
		case 2048:
		case 4096:
		case 8192:
		case 16384:
		case 32768:
		case 65536:
		case 131072:
		case 262144:
		case 524288:
		case 1048576:
		case 2097152:
		case 4194304:
		case 8388608:
		case 16777216:
		case 33554432:
			e = 128;
			break;
		case 268435456:
			e = 134217728;
			break;
		default:
			e = 0;
	}
	return e;
}
function Oo(e) {
	return (e &= -e), 2 < e ? (8 < e ? (e & 134217727 ? 32 : 268435456) : 8) : 2;
}
function rm() {
	var e = te.p;
	return e !== 0 ? e : ((e = window.event), e === void 0 ? 32 : Op(e.type));
}
function Qu(e, t) {
	var a = te.p;
	try {
		return (te.p = e), t();
	} finally {
		te.p = a;
	}
}
var qa = Math.random().toString(36).slice(2),
	ke = "__reactFiber$" + qa,
	We = "__reactProps$" + qa,
	$s = "__reactContainer$" + qa,
	Er = "__reactEvents$" + qa,
	ag = "__reactListeners$" + qa,
	sg = "__reactHandles$" + qa,
	Xu = "__reactResources$" + qa,
	tn = "__reactMarker$" + qa;
function Do(e) {
	delete e[ke], delete e[We], delete e[Er], delete e[ag], delete e[sg];
}
function bs(e) {
	var t = e[ke];
	if (t) return t;
	for (var a = e.parentNode; a; ) {
		if ((t = a[$s] || a[ke])) {
			if (
				((a = t.alternate),
				t.child !== null || (a !== null && a.child !== null))
			)
				for (e = Pd(e); e !== null; ) {
					if ((a = e[ke])) return a;
					e = Pd(e);
				}
			return t;
		}
		(e = a), (a = e.parentNode);
	}
	return null;
}
function Ks(e) {
	if ((e = e[ke] || e[$s])) {
		var t = e.tag;
		if (
			t === 5 ||
			t === 6 ||
			t === 13 ||
			t === 31 ||
			t === 26 ||
			t === 27 ||
			t === 3
		)
			return e;
	}
	return null;
}
function bl(e) {
	var t = e.tag;
	if (t === 5 || t === 26 || t === 27 || t === 6) return e.stateNode;
	throw Error(A(33));
}
function _s(e) {
	var t = e[Xu];
	return (
		t ||
			(t = e[Xu] = { hoistableStyles: new Map(), hoistableScripts: new Map() }),
		t
	);
}
function Me(e) {
	e[tn] = !0;
}
var om = new Set(),
	um = {};
function ss(e, t) {
	Ls(e, t), Ls(e + "Capture", t);
}
function Ls(e, t) {
	for (um[e] = t, e = 0; e < t.length; e++) om.add(t[e]);
}
var lg =
		/^[:A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD][:A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\-.0-9\u00B7\u0300-\u036F\u203F-\u2040]*$/,
	Zu = {},
	$u = {};
function ng(e) {
	return wr.call($u, e)
		? !0
		: wr.call(Zu, e)
			? !1
			: lg.test(e)
				? ($u[e] = !0)
				: ((Zu[e] = !0), !1);
}
function kn(e, t, a) {
	if (ng(t))
		if (a === null) e.removeAttribute(t);
		else {
			switch (typeof a) {
				case "undefined":
				case "function":
				case "symbol":
					e.removeAttribute(t);
					return;
				case "boolean": {
					var s = t.toLowerCase().slice(0, 5);
					if (s !== "data-" && s !== "aria-") {
						e.removeAttribute(t);
						return;
					}
				}
			}
			e.setAttribute(t, "" + a);
		}
}
function jn(e, t, a) {
	if (a === null) e.removeAttribute(t);
	else {
		switch (typeof a) {
			case "undefined":
			case "function":
			case "symbol":
			case "boolean":
				e.removeAttribute(t);
				return;
		}
		e.setAttribute(t, "" + a);
	}
}
function Vt(e, t, a, s) {
	if (s === null) e.removeAttribute(a);
	else {
		switch (typeof s) {
			case "undefined":
			case "function":
			case "symbol":
			case "boolean":
				e.removeAttribute(a);
				return;
		}
		e.setAttributeNS(t, a, "" + s);
	}
}
function pt(e) {
	switch (typeof e) {
		case "bigint":
		case "boolean":
		case "number":
		case "string":
		case "undefined":
			return e;
		case "object":
			return e;
		default:
			return "";
	}
}
function dm(e) {
	var t = e.type;
	return (
		(e = e.nodeName) &&
		e.toLowerCase() === "input" &&
		(t === "checkbox" || t === "radio")
	);
}
function ig(e, t, a) {
	var s = Object.getOwnPropertyDescriptor(e.constructor.prototype, t);
	if (
		!Object.hasOwn(e, t) &&
		typeof s < "u" &&
		typeof s.get == "function" &&
		typeof s.set == "function"
	) {
		var n = s.get,
			i = s.set;
		return (
			Object.defineProperty(e, t, {
				configurable: !0,
				get: function () {
					return n.call(this);
				},
				set: function (c) {
					(a = "" + c), i.call(this, c);
				},
			}),
			Object.defineProperty(e, t, { enumerable: s.enumerable }),
			{
				getValue: () => a,
				setValue: (c) => {
					a = "" + c;
				},
				stopTracking: () => {
					(e._valueTracker = null), delete e[t];
				},
			}
		);
	}
}
function Cr(e) {
	if (!e._valueTracker) {
		var t = dm(e) ? "checked" : "value";
		e._valueTracker = ig(e, t, "" + e[t]);
	}
}
function fm(e) {
	if (!e) return !1;
	var t = e._valueTracker;
	if (!t) return !0;
	var a = t.getValue(),
		s = "";
	return (
		e && (s = dm(e) ? (e.checked ? "true" : "false") : e.value),
		(e = s),
		e !== a ? (t.setValue(e), !0) : !1
	);
}
function ri(e) {
	if (((e = e || (typeof document < "u" ? document : void 0)), typeof e > "u"))
		return null;
	try {
		return e.activeElement || e.body;
	} catch {
		return e.body;
	}
}
var cg = /[\n"\\]/g;
function yt(e) {
	return e.replace(cg, (t) => "\\" + t.charCodeAt(0).toString(16) + " ");
}
function Tr(e, t, a, s, n, i, c, r) {
	(e.name = ""),
		c != null &&
		typeof c != "function" &&
		typeof c != "symbol" &&
		typeof c != "boolean"
			? (e.type = c)
			: e.removeAttribute("type"),
		t != null
			? c === "number"
				? ((t === 0 && e.value === "") || e.value != t) &&
					(e.value = "" + pt(t))
				: e.value !== "" + pt(t) && (e.value = "" + pt(t))
			: (c !== "submit" && c !== "reset") || e.removeAttribute("value"),
		t != null
			? _r(e, c, pt(t))
			: a != null
				? _r(e, c, pt(a))
				: s != null && e.removeAttribute("value"),
		n == null && i != null && (e.defaultChecked = !!i),
		n != null &&
			(e.checked = n && typeof n != "function" && typeof n != "symbol"),
		r != null &&
		typeof r != "function" &&
		typeof r != "symbol" &&
		typeof r != "boolean"
			? (e.name = "" + pt(r))
			: e.removeAttribute("name");
}
function mm(e, t, a, s, n, i, c, r) {
	if (
		(i != null &&
			typeof i != "function" &&
			typeof i != "symbol" &&
			typeof i != "boolean" &&
			(e.type = i),
		t != null || a != null)
	) {
		if (!((i !== "submit" && i !== "reset") || t != null)) {
			Cr(e);
			return;
		}
		(a = a != null ? "" + pt(a) : ""),
			(t = t != null ? "" + pt(t) : a),
			r || t === e.value || (e.value = t),
			(e.defaultValue = t);
	}
	(s = s ?? n),
		(s = typeof s != "function" && typeof s != "symbol" && !!s),
		(e.checked = r ? e.checked : !!s),
		(e.defaultChecked = !!s),
		c != null &&
			typeof c != "function" &&
			typeof c != "symbol" &&
			typeof c != "boolean" &&
			(e.name = c),
		Cr(e);
}
function _r(e, t, a) {
	(t === "number" && ri(e.ownerDocument) === e) ||
		e.defaultValue === "" + a ||
		(e.defaultValue = "" + a);
}
function As(e, t, a, s) {
	if (((e = e.options), t)) {
		t = {};
		for (var n = 0; n < a.length; n++) t["$" + a[n]] = !0;
		for (a = 0; a < e.length; a++)
			(n = Object.hasOwn(t, "$" + e[a].value)),
				e[a].selected !== n && (e[a].selected = n),
				n && s && (e[a].defaultSelected = !0);
	} else {
		for (a = "" + pt(a), t = null, n = 0; n < e.length; n++) {
			if (e[n].value === a) {
				(e[n].selected = !0), s && (e[n].defaultSelected = !0);
				return;
			}
			t !== null || e[n].disabled || (t = e[n]);
		}
		t !== null && (t.selected = !0);
	}
}
function hm(e, t, a) {
	if (
		t != null &&
		((t = "" + pt(t)), t !== e.value && (e.value = t), a == null)
	) {
		e.defaultValue !== t && (e.defaultValue = t);
		return;
	}
	e.defaultValue = a != null ? "" + pt(a) : "";
}
function pm(e, t, a, s) {
	if (t == null) {
		if (s != null) {
			if (a != null) throw Error(A(92));
			if (gl(s)) {
				if (1 < s.length) throw Error(A(93));
				s = s[0];
			}
			a = s;
		}
		a == null && (a = ""), (t = a);
	}
	(a = pt(t)),
		(e.defaultValue = a),
		(s = e.textContent),
		s === a && s !== "" && s !== null && (e.value = s),
		Cr(e);
}
function ks(e, t) {
	if (t) {
		var a = e.firstChild;
		if (a && a === e.lastChild && a.nodeType === 3) {
			a.nodeValue = t;
			return;
		}
	}
	e.textContent = t;
}
var rg = new Set(
	"animationIterationCount aspectRatio borderImageOutset borderImageSlice borderImageWidth boxFlex boxFlexGroup boxOrdinalGroup columnCount columns flex flexGrow flexPositive flexShrink flexNegative flexOrder gridArea gridRow gridRowEnd gridRowSpan gridRowStart gridColumn gridColumnEnd gridColumnSpan gridColumnStart fontWeight lineClamp lineHeight opacity order orphans scale tabSize widows zIndex zoom fillOpacity floodOpacity stopOpacity strokeDasharray strokeDashoffset strokeMiterlimit strokeOpacity strokeWidth MozAnimationIterationCount MozBoxFlex MozBoxFlexGroup MozLineClamp msAnimationIterationCount msFlex msZoom msFlexGrow msFlexNegative msFlexOrder msFlexPositive msFlexShrink msGridColumn msGridColumnSpan msGridRow msGridRowSpan WebkitAnimationIterationCount WebkitBoxFlex WebKitBoxFlexGroup WebkitBoxOrdinalGroup WebkitColumnCount WebkitColumns WebkitFlex WebkitFlexGrow WebkitFlexPositive WebkitFlexShrink WebkitLineClamp".split(
		" ",
	),
);
function Ku(e, t, a) {
	var s = t.indexOf("--") === 0;
	a == null || typeof a == "boolean" || a === ""
		? s
			? e.setProperty(t, "")
			: t === "float"
				? (e.cssFloat = "")
				: (e[t] = "")
		: s
			? e.setProperty(t, a)
			: typeof a != "number" || a === 0 || rg.has(t)
				? t === "float"
					? (e.cssFloat = a)
					: (e[t] = ("" + a).trim())
				: (e[t] = a + "px");
}
function xm(e, t, a) {
	if (t != null && typeof t != "object") throw Error(A(62));
	if (((e = e.style), a != null)) {
		for (var s in a)
			!Object.hasOwn(a, s) ||
				(t != null && Object.hasOwn(t, s)) ||
				(s.indexOf("--") === 0
					? e.setProperty(s, "")
					: s === "float"
						? (e.cssFloat = "")
						: (e[s] = ""));
		for (var n in t)
			(s = t[n]), Object.hasOwn(t, n) && a[n] !== s && Ku(e, n, s);
	} else for (var i in t) Object.hasOwn(t, i) && Ku(e, i, t[i]);
}
function Mo(e) {
	if (e.indexOf("-") === -1) return !1;
	switch (e) {
		case "annotation-xml":
		case "color-profile":
		case "font-face":
		case "font-face-src":
		case "font-face-uri":
		case "font-face-format":
		case "font-face-name":
		case "missing-glyph":
			return !1;
		default:
			return !0;
	}
}
var og = new Map([
		["acceptCharset", "accept-charset"],
		["htmlFor", "for"],
		["httpEquiv", "http-equiv"],
		["crossOrigin", "crossorigin"],
		["accentHeight", "accent-height"],
		["alignmentBaseline", "alignment-baseline"],
		["arabicForm", "arabic-form"],
		["baselineShift", "baseline-shift"],
		["capHeight", "cap-height"],
		["clipPath", "clip-path"],
		["clipRule", "clip-rule"],
		["colorInterpolation", "color-interpolation"],
		["colorInterpolationFilters", "color-interpolation-filters"],
		["colorProfile", "color-profile"],
		["colorRendering", "color-rendering"],
		["dominantBaseline", "dominant-baseline"],
		["enableBackground", "enable-background"],
		["fillOpacity", "fill-opacity"],
		["fillRule", "fill-rule"],
		["floodColor", "flood-color"],
		["floodOpacity", "flood-opacity"],
		["fontFamily", "font-family"],
		["fontSize", "font-size"],
		["fontSizeAdjust", "font-size-adjust"],
		["fontStretch", "font-stretch"],
		["fontStyle", "font-style"],
		["fontVariant", "font-variant"],
		["fontWeight", "font-weight"],
		["glyphName", "glyph-name"],
		["glyphOrientationHorizontal", "glyph-orientation-horizontal"],
		["glyphOrientationVertical", "glyph-orientation-vertical"],
		["horizAdvX", "horiz-adv-x"],
		["horizOriginX", "horiz-origin-x"],
		["imageRendering", "image-rendering"],
		["letterSpacing", "letter-spacing"],
		["lightingColor", "lighting-color"],
		["markerEnd", "marker-end"],
		["markerMid", "marker-mid"],
		["markerStart", "marker-start"],
		["overlinePosition", "overline-position"],
		["overlineThickness", "overline-thickness"],
		["paintOrder", "paint-order"],
		["panose-1", "panose-1"],
		["pointerEvents", "pointer-events"],
		["renderingIntent", "rendering-intent"],
		["shapeRendering", "shape-rendering"],
		["stopColor", "stop-color"],
		["stopOpacity", "stop-opacity"],
		["strikethroughPosition", "strikethrough-position"],
		["strikethroughThickness", "strikethrough-thickness"],
		["strokeDasharray", "stroke-dasharray"],
		["strokeDashoffset", "stroke-dashoffset"],
		["strokeLinecap", "stroke-linecap"],
		["strokeLinejoin", "stroke-linejoin"],
		["strokeMiterlimit", "stroke-miterlimit"],
		["strokeOpacity", "stroke-opacity"],
		["strokeWidth", "stroke-width"],
		["textAnchor", "text-anchor"],
		["textDecoration", "text-decoration"],
		["textRendering", "text-rendering"],
		["transformOrigin", "transform-origin"],
		["underlinePosition", "underline-position"],
		["underlineThickness", "underline-thickness"],
		["unicodeBidi", "unicode-bidi"],
		["unicodeRange", "unicode-range"],
		["unitsPerEm", "units-per-em"],
		["vAlphabetic", "v-alphabetic"],
		["vHanging", "v-hanging"],
		["vIdeographic", "v-ideographic"],
		["vMathematical", "v-mathematical"],
		["vectorEffect", "vector-effect"],
		["vertAdvY", "vert-adv-y"],
		["vertOriginX", "vert-origin-x"],
		["vertOriginY", "vert-origin-y"],
		["wordSpacing", "word-spacing"],
		["writingMode", "writing-mode"],
		["xmlnsXlink", "xmlns:xlink"],
		["xHeight", "x-height"],
	]),
	ug =
		/^[\u0000-\u001F ]*j[\r\n\t]*a[\r\n\t]*v[\r\n\t]*a[\r\n\t]*s[\r\n\t]*c[\r\n\t]*r[\r\n\t]*i[\r\n\t]*p[\r\n\t]*t[\r\n\t]*:/i;
function Bn(e) {
	return ug.test("" + e)
		? "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')"
		: e;
}
function Wt() {}
var Ar = null;
function zo(e) {
	return (
		(e = e.target || e.srcElement || window),
		e.correspondingUseElement && (e = e.correspondingUseElement),
		e.nodeType === 3 ? e.parentNode : e
	);
}
var ys = null,
	Rs = null;
function Ju(e) {
	var t = Ks(e);
	if (t && (e = t.stateNode)) {
		var a = e[We] || null;
		switch (((e = t.stateNode), t.type)) {
			case "input":
				if (
					(Tr(
						e,
						a.value,
						a.defaultValue,
						a.defaultValue,
						a.checked,
						a.defaultChecked,
						a.type,
						a.name,
					),
					(t = a.name),
					a.type === "radio" && t != null)
				) {
					for (a = e; a.parentNode; ) a = a.parentNode;
					for (
						a = a.querySelectorAll(
							'input[name="' + yt("" + t) + '"][type="radio"]',
						),
							t = 0;
						t < a.length;
						t++
					) {
						var s = a[t];
						if (s !== e && s.form === e.form) {
							var n = s[We] || null;
							if (!n) throw Error(A(90));
							Tr(
								s,
								n.value,
								n.defaultValue,
								n.defaultValue,
								n.checked,
								n.defaultChecked,
								n.type,
								n.name,
							);
						}
					}
					for (t = 0; t < a.length; t++) (s = a[t]), s.form === e.form && fm(s);
				}
				break;
			case "textarea":
				hm(e, a.value, a.defaultValue);
				break;
			case "select":
				(t = a.value), t != null && As(e, !!a.multiple, t, !1);
		}
	}
}
var Ac = !1;
function gm(e, t, a) {
	if (Ac) return e(t, a);
	Ac = !0;
	try {
		var s = e(t);
		return s;
	} finally {
		if (
			((Ac = !1),
			(ys !== null || Rs !== null) &&
				(Fi(), ys && ((t = ys), (e = Rs), (Rs = ys = null), Ju(t), e)))
		)
			for (t = 0; t < e.length; t++) Ju(e[t]);
	}
}
function kl(e, t) {
	var a = e.stateNode;
	if (a === null) return null;
	var s = a[We] || null;
	if (s === null) return null;
	a = s[t];
	switch (t) {
		case "onClick":
		case "onClickCapture":
		case "onDoubleClick":
		case "onDoubleClickCapture":
		case "onMouseDown":
		case "onMouseDownCapture":
		case "onMouseMove":
		case "onMouseMoveCapture":
		case "onMouseUp":
		case "onMouseUpCapture":
		case "onMouseEnter":
			(s = !s.disabled) ||
				((e = e.type),
				(s = !(
					e === "button" ||
					e === "input" ||
					e === "select" ||
					e === "textarea"
				))),
				(e = !s);
			break;
		default:
			e = !1;
	}
	if (e) return null;
	if (a && typeof a != "function") throw Error(A(231, t, typeof a));
	return a;
}
var aa = !(
		typeof window > "u" ||
		typeof window.document > "u" ||
		typeof window.document.createElement > "u"
	),
	Rr = !1;
if (aa)
	try {
		var rl = {};
		Object.defineProperty(rl, "passive", {
			get: () => {
				Rr = !0;
			},
		}),
			window.addEventListener("test", rl, rl),
			window.removeEventListener("test", rl, rl);
	} catch {
		Rr = !1;
	}
var ja = null,
	Uo = null,
	qn = null;
function bm() {
	if (qn) return qn;
	var e,
		t = Uo,
		a = t.length,
		s,
		n = "value" in ja ? ja.value : ja.textContent,
		i = n.length;
	for (e = 0; e < a && t[e] === n[e]; e++);
	var c = a - e;
	for (s = 1; s <= c && t[a - s] === n[i - s]; s++);
	return (qn = n.slice(e, 1 < s ? 1 - s : void 0));
}
function Hn(e) {
	var t = e.keyCode;
	return (
		"charCode" in e
			? ((e = e.charCode), e === 0 && t === 13 && (e = 13))
			: (e = t),
		e === 10 && (e = 13),
		32 <= e || e === 13 ? e : 0
	);
}
function Nn() {
	return !0;
}
function Fu() {
	return !1;
}
function Ie(e) {
	function t(a, s, n, i, c) {
		(this._reactName = a),
			(this._targetInst = n),
			(this.type = s),
			(this.nativeEvent = i),
			(this.target = c),
			(this.currentTarget = null);
		for (var r in e)
			Object.hasOwn(e, r) && ((a = e[r]), (this[r] = a ? a(i) : i[r]));
		return (
			(this.isDefaultPrevented = (
				i.defaultPrevented != null
					? i.defaultPrevented
					: i.returnValue === !1
			)
				? Nn
				: Fu),
			(this.isPropagationStopped = Fu),
			this
		);
	}
	return (
		ge(t.prototype, {
			preventDefault: function () {
				this.defaultPrevented = !0;
				var a = this.nativeEvent;
				a &&
					(a.preventDefault
						? a.preventDefault()
						: typeof a.returnValue != "unknown" && (a.returnValue = !1),
					(this.isDefaultPrevented = Nn));
			},
			stopPropagation: function () {
				var a = this.nativeEvent;
				a &&
					(a.stopPropagation
						? a.stopPropagation()
						: typeof a.cancelBubble != "unknown" && (a.cancelBubble = !0),
					(this.isPropagationStopped = Nn));
			},
			persist: () => {},
			isPersistent: Nn,
		}),
		t
	);
}
var ls = {
		eventPhase: 0,
		bubbles: 0,
		cancelable: 0,
		timeStamp: (e) => e.timeStamp || Date.now(),
		defaultPrevented: 0,
		isTrusted: 0,
	},
	qi = Ie(ls),
	an = ge({}, ls, { view: 0, detail: 0 }),
	dg = Ie(an),
	Rc,
	Oc,
	ol,
	Hi = ge({}, an, {
		screenX: 0,
		screenY: 0,
		clientX: 0,
		clientY: 0,
		pageX: 0,
		pageY: 0,
		ctrlKey: 0,
		shiftKey: 0,
		altKey: 0,
		metaKey: 0,
		getModifierState: Lo,
		button: 0,
		buttons: 0,
		relatedTarget: (e) =>
			e.relatedTarget === void 0
				? e.fromElement === e.srcElement
					? e.toElement
					: e.fromElement
				: e.relatedTarget,
		movementX: (e) =>
			"movementX" in e
				? e.movementX
				: (e !== ol &&
						(ol && e.type === "mousemove"
							? ((Rc = e.screenX - ol.screenX), (Oc = e.screenY - ol.screenY))
							: (Oc = Rc = 0),
						(ol = e)),
					Rc),
		movementY: (e) => ("movementY" in e ? e.movementY : Oc),
	}),
	Wu = Ie(Hi),
	fg = ge({}, Hi, { dataTransfer: 0 }),
	mg = Ie(fg),
	hg = ge({}, an, { relatedTarget: 0 }),
	Dc = Ie(hg),
	pg = ge({}, ls, { animationName: 0, elapsedTime: 0, pseudoElement: 0 }),
	xg = Ie(pg),
	gg = ge({}, ls, {
		clipboardData: (e) =>
			"clipboardData" in e ? e.clipboardData : window.clipboardData,
	}),
	bg = Ie(gg),
	yg = ge({}, ls, { data: 0 }),
	Pu = Ie(yg),
	vg = {
		Esc: "Escape",
		Spacebar: " ",
		Left: "ArrowLeft",
		Up: "ArrowUp",
		Right: "ArrowRight",
		Down: "ArrowDown",
		Del: "Delete",
		Win: "OS",
		Menu: "ContextMenu",
		Apps: "ContextMenu",
		Scroll: "ScrollLock",
		MozPrintableKey: "Unidentified",
	},
	jg = {
		8: "Backspace",
		9: "Tab",
		12: "Clear",
		13: "Enter",
		16: "Shift",
		17: "Control",
		18: "Alt",
		19: "Pause",
		20: "CapsLock",
		27: "Escape",
		32: " ",
		33: "PageUp",
		34: "PageDown",
		35: "End",
		36: "Home",
		37: "ArrowLeft",
		38: "ArrowUp",
		39: "ArrowRight",
		40: "ArrowDown",
		45: "Insert",
		46: "Delete",
		112: "F1",
		113: "F2",
		114: "F3",
		115: "F4",
		116: "F5",
		117: "F6",
		118: "F7",
		119: "F8",
		120: "F9",
		121: "F10",
		122: "F11",
		123: "F12",
		144: "NumLock",
		145: "ScrollLock",
		224: "Meta",
	},
	Ng = {
		Alt: "altKey",
		Control: "ctrlKey",
		Meta: "metaKey",
		Shift: "shiftKey",
	};
function Sg(e) {
	var t = this.nativeEvent;
	return t.getModifierState ? t.getModifierState(e) : (e = Ng[e]) ? !!t[e] : !1;
}
function Lo() {
	return Sg;
}
var wg = ge({}, an, {
		key: (e) => {
			if (e.key) {
				var t = vg[e.key] || e.key;
				if (t !== "Unidentified") return t;
			}
			return e.type === "keypress"
				? ((e = Hn(e)), e === 13 ? "Enter" : String.fromCharCode(e))
				: e.type === "keydown" || e.type === "keyup"
					? jg[e.keyCode] || "Unidentified"
					: "";
		},
		code: 0,
		location: 0,
		ctrlKey: 0,
		shiftKey: 0,
		altKey: 0,
		metaKey: 0,
		repeat: 0,
		locale: 0,
		getModifierState: Lo,
		charCode: (e) => (e.type === "keypress" ? Hn(e) : 0),
		keyCode: (e) =>
			e.type === "keydown" || e.type === "keyup" ? e.keyCode : 0,
		which: (e) =>
			e.type === "keypress"
				? Hn(e)
				: e.type === "keydown" || e.type === "keyup"
					? e.keyCode
					: 0,
	}),
	Eg = Ie(wg),
	Cg = ge({}, Hi, {
		pointerId: 0,
		width: 0,
		height: 0,
		pressure: 0,
		tangentialPressure: 0,
		tiltX: 0,
		tiltY: 0,
		twist: 0,
		pointerType: 0,
		isPrimary: 0,
	}),
	Iu = Ie(Cg),
	Tg = ge({}, an, {
		touches: 0,
		targetTouches: 0,
		changedTouches: 0,
		altKey: 0,
		metaKey: 0,
		ctrlKey: 0,
		shiftKey: 0,
		getModifierState: Lo,
	}),
	_g = Ie(Tg),
	Ag = ge({}, ls, { propertyName: 0, elapsedTime: 0, pseudoElement: 0 }),
	Rg = Ie(Ag),
	Og = ge({}, Hi, {
		deltaX: (e) =>
			"deltaX" in e ? e.deltaX : "wheelDeltaX" in e ? -e.wheelDeltaX : 0,
		deltaY: (e) =>
			"deltaY" in e
				? e.deltaY
				: "wheelDeltaY" in e
					? -e.wheelDeltaY
					: "wheelDelta" in e
						? -e.wheelDelta
						: 0,
		deltaZ: 0,
		deltaMode: 0,
	}),
	Dg = Ie(Og),
	Mg = ge({}, ls, { newState: 0, oldState: 0 }),
	zg = Ie(Mg),
	Ug = [9, 13, 27, 32],
	ko = aa && "CompositionEvent" in window,
	Sl = null;
aa && "documentMode" in document && (Sl = document.documentMode);
var Lg = aa && "TextEvent" in window && !Sl,
	ym = aa && (!ko || (Sl && 8 < Sl && 11 >= Sl)),
	ed = " ",
	td = !1;
function vm(e, t) {
	switch (e) {
		case "keyup":
			return Ug.indexOf(t.keyCode) !== -1;
		case "keydown":
			return t.keyCode !== 229;
		case "keypress":
		case "mousedown":
		case "focusout":
			return !0;
		default:
			return !1;
	}
}
function jm(e) {
	return (e = e.detail), typeof e == "object" && "data" in e ? e.data : null;
}
var vs = !1;
function kg(e, t) {
	switch (e) {
		case "compositionend":
			return jm(t);
		case "keypress":
			return t.which !== 32 ? null : ((td = !0), ed);
		case "textInput":
			return (e = t.data), e === ed && td ? null : e;
		default:
			return null;
	}
}
function Bg(e, t) {
	if (vs)
		return e === "compositionend" || (!ko && vm(e, t))
			? ((e = bm()), (qn = Uo = ja = null), (vs = !1), e)
			: null;
	switch (e) {
		case "paste":
			return null;
		case "keypress":
			if (!(t.ctrlKey || t.altKey || t.metaKey) || (t.ctrlKey && t.altKey)) {
				if (t.char && 1 < t.char.length) return t.char;
				if (t.which) return String.fromCharCode(t.which);
			}
			return null;
		case "compositionend":
			return ym && t.locale !== "ko" ? null : t.data;
		default:
			return null;
	}
}
var qg = {
	color: !0,
	date: !0,
	datetime: !0,
	"datetime-local": !0,
	email: !0,
	month: !0,
	number: !0,
	password: !0,
	range: !0,
	search: !0,
	tel: !0,
	text: !0,
	time: !0,
	url: !0,
	week: !0,
};
function ad(e) {
	var t = e && e.nodeName && e.nodeName.toLowerCase();
	return t === "input" ? !!qg[e.type] : t === "textarea";
}
function Nm(e, t, a, s) {
	ys ? (Rs ? Rs.push(s) : (Rs = [s])) : (ys = s),
		(t = Ci(t, "onChange")),
		0 < t.length &&
			((a = new qi("onChange", "change", null, a, s)),
			e.push({ event: a, listeners: t }));
}
var wl = null,
	Bl = null;
function Hg(e) {
	gp(e, 0);
}
function Yi(e) {
	var t = bl(e);
	if (fm(t)) return e;
}
function sd(e, t) {
	if (e === "change") return t;
}
var Sm = !1;
if (aa) {
	var Mc;
	if (aa) {
		var zc = "oninput" in document;
		if (!zc) {
			var ld = document.createElement("div");
			ld.setAttribute("oninput", "return;"),
				(zc = typeof ld.oninput == "function");
		}
		Mc = zc;
	} else Mc = !1;
	Sm = Mc && (!document.documentMode || 9 < document.documentMode);
}
function nd() {
	wl && (wl.detachEvent("onpropertychange", wm), (Bl = wl = null));
}
function wm(e) {
	if (e.propertyName === "value" && Yi(Bl)) {
		var t = [];
		Nm(t, Bl, e, zo(e)), gm(Hg, t);
	}
}
function Yg(e, t, a) {
	e === "focusin"
		? (nd(), (wl = t), (Bl = a), wl.attachEvent("onpropertychange", wm))
		: e === "focusout" && nd();
}
function Gg(e) {
	if (e === "selectionchange" || e === "keyup" || e === "keydown")
		return Yi(Bl);
}
function Vg(e, t) {
	if (e === "click") return Yi(t);
}
function Qg(e, t) {
	if (e === "input" || e === "change") return Yi(t);
}
function Xg(e, t) {
	return (e === t && (e !== 0 || 1 / e === 1 / t)) || (e !== e && t !== t);
}
var rt = typeof Object.is == "function" ? Object.is : Xg;
function ql(e, t) {
	if (rt(e, t)) return !0;
	if (typeof e != "object" || e === null || typeof t != "object" || t === null)
		return !1;
	var a = Object.keys(e),
		s = Object.keys(t);
	if (a.length !== s.length) return !1;
	for (s = 0; s < a.length; s++) {
		var n = a[s];
		if (!wr.call(t, n) || !rt(e[n], t[n])) return !1;
	}
	return !0;
}
function id(e) {
	for (; e && e.firstChild; ) e = e.firstChild;
	return e;
}
function cd(e, t) {
	var a = id(e);
	e = 0;
	for (var s; a; ) {
		if (a.nodeType === 3) {
			if (((s = e + a.textContent.length), e <= t && s >= t))
				return { node: a, offset: t - e };
			e = s;
		}
		e: {
			for (; a; ) {
				if (a.nextSibling) {
					a = a.nextSibling;
					break e;
				}
				a = a.parentNode;
			}
			a = void 0;
		}
		a = id(a);
	}
}
function Em(e, t) {
	return e && t
		? e === t
			? !0
			: e && e.nodeType === 3
				? !1
				: t && t.nodeType === 3
					? Em(e, t.parentNode)
					: "contains" in e
						? e.contains(t)
						: e.compareDocumentPosition
							? !!(e.compareDocumentPosition(t) & 16)
							: !1
		: !1;
}
function Cm(e) {
	e =
		e != null && e.ownerDocument != null && e.ownerDocument.defaultView != null
			? e.ownerDocument.defaultView
			: window;
	for (var t = ri(e.document); t instanceof e.HTMLIFrameElement; ) {
		try {
			var a = typeof t.contentWindow.location.href == "string";
		} catch {
			a = !1;
		}
		if (a) e = t.contentWindow;
		else break;
		t = ri(e.document);
	}
	return t;
}
function Bo(e) {
	var t = e && e.nodeName && e.nodeName.toLowerCase();
	return (
		t &&
		((t === "input" &&
			(e.type === "text" ||
				e.type === "search" ||
				e.type === "tel" ||
				e.type === "url" ||
				e.type === "password")) ||
			t === "textarea" ||
			e.contentEditable === "true")
	);
}
var Zg = aa && "documentMode" in document && 11 >= document.documentMode,
	js = null,
	Or = null,
	El = null,
	Dr = !1;
function rd(e, t, a) {
	var s = a.window === a ? a.document : a.nodeType === 9 ? a : a.ownerDocument;
	Dr ||
		js == null ||
		js !== ri(s) ||
		((s = js),
		"selectionStart" in s && Bo(s)
			? (s = { start: s.selectionStart, end: s.selectionEnd })
			: ((s = (
					(s.ownerDocument && s.ownerDocument.defaultView) ||
					window
				).getSelection()),
				(s = {
					anchorNode: s.anchorNode,
					anchorOffset: s.anchorOffset,
					focusNode: s.focusNode,
					focusOffset: s.focusOffset,
				})),
		(El && ql(El, s)) ||
			((El = s),
			(s = Ci(Or, "onSelect")),
			0 < s.length &&
				((t = new qi("onSelect", "select", null, t, a)),
				e.push({ event: t, listeners: s }),
				(t.target = js))));
}
function Ga(e, t) {
	var a = {};
	return (
		(a[e.toLowerCase()] = t.toLowerCase()),
		(a["Webkit" + e] = "webkit" + t),
		(a["Moz" + e] = "moz" + t),
		a
	);
}
var Ns = {
		animationend: Ga("Animation", "AnimationEnd"),
		animationiteration: Ga("Animation", "AnimationIteration"),
		animationstart: Ga("Animation", "AnimationStart"),
		transitionrun: Ga("Transition", "TransitionRun"),
		transitionstart: Ga("Transition", "TransitionStart"),
		transitioncancel: Ga("Transition", "TransitionCancel"),
		transitionend: Ga("Transition", "TransitionEnd"),
	},
	Uc = {},
	Tm = {};
aa &&
	((Tm = document.createElement("div").style),
	"AnimationEvent" in window ||
		(delete Ns.animationend.animation,
		delete Ns.animationiteration.animation,
		delete Ns.animationstart.animation),
	"TransitionEvent" in window || delete Ns.transitionend.transition);
function ns(e) {
	if (Uc[e]) return Uc[e];
	if (!Ns[e]) return e;
	var t = Ns[e],
		a;
	for (a in t) if (Object.hasOwn(t, a) && a in Tm) return (Uc[e] = t[a]);
	return e;
}
var _m = ns("animationend"),
	Am = ns("animationiteration"),
	Rm = ns("animationstart"),
	$g = ns("transitionrun"),
	Kg = ns("transitionstart"),
	Jg = ns("transitioncancel"),
	Om = ns("transitionend"),
	Dm = new Map(),
	Mr =
		"abort auxClick beforeToggle cancel canPlay canPlayThrough click close contextMenu copy cut drag dragEnd dragEnter dragExit dragLeave dragOver dragStart drop durationChange emptied encrypted ended error gotPointerCapture input invalid keyDown keyPress keyUp load loadedData loadedMetadata loadStart lostPointerCapture mouseDown mouseMove mouseOut mouseOver mouseUp paste pause play playing pointerCancel pointerDown pointerMove pointerOut pointerOver pointerUp progress rateChange reset resize seeked seeking stalled submit suspend timeUpdate touchCancel touchEnd touchStart volumeChange scroll toggle touchMove waiting wheel".split(
			" ",
		);
Mr.push("scrollEnd");
function Rt(e, t) {
	Dm.set(e, t), ss(t, [e]);
}
var oi =
		typeof reportError == "function"
			? reportError
			: (e) => {
					if (
						typeof window == "object" &&
						typeof window.ErrorEvent == "function"
					) {
						var t = new window.ErrorEvent("error", {
							bubbles: !0,
							cancelable: !0,
							message:
								typeof e == "object" &&
								e !== null &&
								typeof e.message == "string"
									? String(e.message)
									: String(e),
							error: e,
						});
						if (!window.dispatchEvent(t)) return;
					} else if (
						typeof process == "object" &&
						typeof process.emit == "function"
					) {
						process.emit("uncaughtException", e);
						return;
					}
					console.error(e);
				},
	ht = [],
	Ss = 0,
	qo = 0;
function Gi() {
	for (var e = Ss, t = (qo = Ss = 0); t < e; ) {
		var a = ht[t];
		ht[t++] = null;
		var s = ht[t];
		ht[t++] = null;
		var n = ht[t];
		ht[t++] = null;
		var i = ht[t];
		if (((ht[t++] = null), s !== null && n !== null)) {
			var c = s.pending;
			c === null ? (n.next = n) : ((n.next = c.next), (c.next = n)),
				(s.pending = n);
		}
		i !== 0 && Mm(a, n, i);
	}
}
function Vi(e, t, a, s) {
	(ht[Ss++] = e),
		(ht[Ss++] = t),
		(ht[Ss++] = a),
		(ht[Ss++] = s),
		(qo |= s),
		(e.lanes |= s),
		(e = e.alternate),
		e !== null && (e.lanes |= s);
}
function Ho(e, t, a, s) {
	return Vi(e, t, a, s), ui(e);
}
function is(e, t) {
	return Vi(e, null, null, t), ui(e);
}
function Mm(e, t, a) {
	e.lanes |= a;
	var s = e.alternate;
	s !== null && (s.lanes |= a);
	for (var n = !1, i = e.return; i !== null; )
		(i.childLanes |= a),
			(s = i.alternate),
			s !== null && (s.childLanes |= a),
			i.tag === 22 &&
				((e = i.stateNode), e === null || e._visibility & 1 || (n = !0)),
			(e = i),
			(i = i.return);
	return e.tag === 3
		? ((i = e.stateNode),
			n &&
				t !== null &&
				((n = 31 - it(a)),
				(e = i.hiddenUpdates),
				(s = e[n]),
				s === null ? (e[n] = [t]) : s.push(t),
				(t.lane = a | 536870912)),
			i)
		: null;
}
function ui(e) {
	if (50 < zl) throw ((zl = 0), (eo = null), Error(A(185)));
	for (var t = e.return; t !== null; ) (e = t), (t = e.return);
	return e.tag === 3 ? e.stateNode : null;
}
var ws = {};
function Fg(e, t, a, s) {
	(this.tag = e),
		(this.key = a),
		(this.sibling =
			this.child =
			this.return =
			this.stateNode =
			this.type =
			this.elementType =
				null),
		(this.index = 0),
		(this.refCleanup = this.ref = null),
		(this.pendingProps = t),
		(this.dependencies =
			this.memoizedState =
			this.updateQueue =
			this.memoizedProps =
				null),
		(this.mode = s),
		(this.subtreeFlags = this.flags = 0),
		(this.deletions = null),
		(this.childLanes = this.lanes = 0),
		(this.alternate = null);
}
function at(e, t, a, s) {
	return new Fg(e, t, a, s);
}
function Yo(e) {
	return (e = e.prototype), !(!e || !e.isReactComponent);
}
function It(e, t) {
	var a = e.alternate;
	return (
		a === null
			? ((a = at(e.tag, t, e.key, e.mode)),
				(a.elementType = e.elementType),
				(a.type = e.type),
				(a.stateNode = e.stateNode),
				(a.alternate = e),
				(e.alternate = a))
			: ((a.pendingProps = t),
				(a.type = e.type),
				(a.flags = 0),
				(a.subtreeFlags = 0),
				(a.deletions = null)),
		(a.flags = e.flags & 65011712),
		(a.childLanes = e.childLanes),
		(a.lanes = e.lanes),
		(a.child = e.child),
		(a.memoizedProps = e.memoizedProps),
		(a.memoizedState = e.memoizedState),
		(a.updateQueue = e.updateQueue),
		(t = e.dependencies),
		(a.dependencies =
			t === null ? null : { lanes: t.lanes, firstContext: t.firstContext }),
		(a.sibling = e.sibling),
		(a.index = e.index),
		(a.ref = e.ref),
		(a.refCleanup = e.refCleanup),
		a
	);
}
function zm(e, t) {
	e.flags &= 65011714;
	var a = e.alternate;
	return (
		a === null
			? ((e.childLanes = 0),
				(e.lanes = t),
				(e.child = null),
				(e.subtreeFlags = 0),
				(e.memoizedProps = null),
				(e.memoizedState = null),
				(e.updateQueue = null),
				(e.dependencies = null),
				(e.stateNode = null))
			: ((e.childLanes = a.childLanes),
				(e.lanes = a.lanes),
				(e.child = a.child),
				(e.subtreeFlags = 0),
				(e.deletions = null),
				(e.memoizedProps = a.memoizedProps),
				(e.memoizedState = a.memoizedState),
				(e.updateQueue = a.updateQueue),
				(e.type = a.type),
				(t = a.dependencies),
				(e.dependencies =
					t === null
						? null
						: { lanes: t.lanes, firstContext: t.firstContext })),
		e
	);
}
function Yn(e, t, a, s, n, i) {
	var c = 0;
	if (((s = e), typeof e == "function")) Yo(e) && (c = 1);
	else if (typeof e == "string")
		c = ty(e, a, Lt.current)
			? 26
			: e === "html" || e === "head" || e === "body"
				? 27
				: 5;
	else
		e: switch (e) {
			case vr:
				return (e = at(31, a, t, n)), (e.elementType = vr), (e.lanes = i), e;
			case xs:
				return Ka(a.children, n, i, t);
			case If:
				(c = 8), (n |= 24);
				break;
			case gr:
				return (
					(e = at(12, a, t, n | 2)), (e.elementType = gr), (e.lanes = i), e
				);
			case br:
				return (e = at(13, a, t, n)), (e.elementType = br), (e.lanes = i), e;
			case yr:
				return (e = at(19, a, t, n)), (e.elementType = yr), (e.lanes = i), e;
			default:
				if (typeof e == "object" && e !== null)
					switch (e.$$typeof) {
						case Ft:
							c = 10;
							break e;
						case em:
							c = 9;
							break e;
						case To:
							c = 11;
							break e;
						case _o:
							c = 14;
							break e;
						case ha:
							(c = 16), (s = null);
							break e;
					}
				(c = 29),
					(a = Error(A(130, e === null ? "null" : typeof e, ""))),
					(s = null);
		}
	return (
		(t = at(c, a, t, n)), (t.elementType = e), (t.type = s), (t.lanes = i), t
	);
}
function Ka(e, t, a, s) {
	return (e = at(7, e, s, t)), (e.lanes = a), e;
}
function Lc(e, t, a) {
	return (e = at(6, e, null, t)), (e.lanes = a), e;
}
function Um(e) {
	var t = at(18, null, null, 0);
	return (t.stateNode = e), t;
}
function kc(e, t, a) {
	return (
		(t = at(4, e.children !== null ? e.children : [], e.key, t)),
		(t.lanes = a),
		(t.stateNode = {
			containerInfo: e.containerInfo,
			pendingChildren: null,
			implementation: e.implementation,
		}),
		t
	);
}
var od = new WeakMap();
function vt(e, t) {
	if (typeof e == "object" && e !== null) {
		var a = od.get(e);
		return a !== void 0
			? a
			: ((t = { value: e, source: t, stack: Vu(t) }), od.set(e, t), t);
	}
	return { value: e, source: t, stack: Vu(t) };
}
var Es = [],
	Cs = 0,
	di = null,
	Hl = 0,
	xt = [],
	gt = 0,
	Ua = null,
	Mt = 1,
	zt = "";
function Kt(e, t) {
	(Es[Cs++] = Hl), (Es[Cs++] = di), (di = e), (Hl = t);
}
function Lm(e, t, a) {
	(xt[gt++] = Mt), (xt[gt++] = zt), (xt[gt++] = Ua), (Ua = e);
	var s = Mt;
	e = zt;
	var n = 32 - it(s) - 1;
	(s &= ~(1 << n)), (a += 1);
	var i = 32 - it(t) + n;
	if (30 < i) {
		var c = n - (n % 5);
		(i = (s & ((1 << c) - 1)).toString(32)),
			(s >>= c),
			(n -= c),
			(Mt = (1 << (32 - it(t) + n)) | (a << n) | s),
			(zt = i + e);
	} else (Mt = (1 << i) | (a << n) | s), (zt = e);
}
function Go(e) {
	e.return !== null && (Kt(e, 1), Lm(e, 1, 0));
}
function Vo(e) {
	for (; e === di; )
		(di = Es[--Cs]), (Es[Cs] = null), (Hl = Es[--Cs]), (Es[Cs] = null);
	for (; e === Ua; )
		(Ua = xt[--gt]),
			(xt[gt] = null),
			(zt = xt[--gt]),
			(xt[gt] = null),
			(Mt = xt[--gt]),
			(xt[gt] = null);
}
function km(e, t) {
	(xt[gt++] = Mt),
		(xt[gt++] = zt),
		(xt[gt++] = Ua),
		(Mt = t.id),
		(zt = t.overflow),
		(Ua = e);
}
var Be = null,
	pe = null,
	I = !1,
	Ca = null,
	jt = !1,
	zr = Error(A(519));
function La(e) {
	var t = Error(
		A(
			418,
			1 < arguments.length && arguments[1] !== void 0 && arguments[1]
				? "text"
				: "HTML",
			"",
		),
	);
	throw (Yl(vt(t, e)), zr);
}
function ud(e) {
	var t = e.stateNode,
		a = e.type,
		s = e.memoizedProps;
	switch (((t[ke] = e), (t[We] = s), a)) {
		case "dialog":
			J("cancel", t), J("close", t);
			break;
		case "iframe":
		case "object":
		case "embed":
			J("load", t);
			break;
		case "video":
		case "audio":
			for (a = 0; a < Xl.length; a++) J(Xl[a], t);
			break;
		case "source":
			J("error", t);
			break;
		case "img":
		case "image":
		case "link":
			J("error", t), J("load", t);
			break;
		case "details":
			J("toggle", t);
			break;
		case "input":
			J("invalid", t),
				mm(
					t,
					s.value,
					s.defaultValue,
					s.checked,
					s.defaultChecked,
					s.type,
					s.name,
					!0,
				);
			break;
		case "select":
			J("invalid", t);
			break;
		case "textarea":
			J("invalid", t), pm(t, s.value, s.defaultValue, s.children);
	}
	(a = s.children),
		(typeof a != "string" && typeof a != "number" && typeof a != "bigint") ||
		t.textContent === "" + a ||
		s.suppressHydrationWarning === !0 ||
		yp(t.textContent, a)
			? (s.popover != null && (J("beforetoggle", t), J("toggle", t)),
				s.onScroll != null && J("scroll", t),
				s.onScrollEnd != null && J("scrollend", t),
				s.onClick != null && (t.onclick = Wt),
				(t = !0))
			: (t = !1),
		t || La(e, !0);
}
function dd(e) {
	for (Be = e.return; Be; )
		switch (Be.tag) {
			case 5:
			case 31:
			case 13:
				jt = !1;
				return;
			case 27:
			case 3:
				jt = !0;
				return;
			default:
				Be = Be.return;
		}
}
function us(e) {
	if (e !== Be) return !1;
	if (!I) return dd(e), (I = !0), !1;
	var t = e.tag,
		a;
	if (
		((a = t !== 3 && t !== 27) &&
			((a = t === 5) &&
				((a = e.type),
				(a = !(a !== "form" && a !== "button") || no(e.type, e.memoizedProps))),
			(a = !a)),
		a && pe && La(e),
		dd(e),
		t === 13)
	) {
		if (((e = e.memoizedState), (e = e !== null ? e.dehydrated : null), !e))
			throw Error(A(317));
		pe = Wd(e);
	} else if (t === 31) {
		if (((e = e.memoizedState), (e = e !== null ? e.dehydrated : null), !e))
			throw Error(A(317));
		pe = Wd(e);
	} else
		t === 27
			? ((t = pe), Ha(e.type) ? ((e = oo), (oo = null), (pe = e)) : (pe = t))
			: (pe = Be ? St(e.stateNode.nextSibling) : null);
	return !0;
}
function Pa() {
	(pe = Be = null), (I = !1);
}
function Bc() {
	var e = Ca;
	return (
		e !== null && (Je === null ? (Je = e) : Je.push.apply(Je, e), (Ca = null)),
		e
	);
}
function Yl(e) {
	Ca === null ? (Ca = [e]) : Ca.push(e);
}
var Ur = Ht(null),
	cs = null,
	Pt = null;
function xa(e, t, a) {
	de(Ur, t._currentValue), (t._currentValue = a);
}
function ea(e) {
	(e._currentValue = Ur.current), ze(Ur);
}
function Lr(e, t, a) {
	for (; e !== null; ) {
		var s = e.alternate;
		if (
			((e.childLanes & t) !== t
				? ((e.childLanes |= t), s !== null && (s.childLanes |= t))
				: s !== null && (s.childLanes & t) !== t && (s.childLanes |= t),
			e === a)
		)
			break;
		e = e.return;
	}
}
function kr(e, t, a, s) {
	var n = e.child;
	for (n !== null && (n.return = e); n !== null; ) {
		var i = n.dependencies;
		if (i !== null) {
			var c = n.child;
			i = i.firstContext;
			e: for (; i !== null; ) {
				var r = i;
				i = n;
				for (var o = 0; o < t.length; o++)
					if (r.context === t[o]) {
						(i.lanes |= a),
							(r = i.alternate),
							r !== null && (r.lanes |= a),
							Lr(i.return, a, e),
							s || (c = null);
						break e;
					}
				i = r.next;
			}
		} else if (n.tag === 18) {
			if (((c = n.return), c === null)) throw Error(A(341));
			(c.lanes |= a),
				(i = c.alternate),
				i !== null && (i.lanes |= a),
				Lr(c, a, e),
				(c = null);
		} else c = n.child;
		if (c !== null) c.return = n;
		else
			for (c = n; c !== null; ) {
				if (c === e) {
					c = null;
					break;
				}
				if (((n = c.sibling), n !== null)) {
					(n.return = c.return), (c = n);
					break;
				}
				c = c.return;
			}
		n = c;
	}
}
function Js(e, t, a, s) {
	e = null;
	for (var n = t, i = !1; n !== null; ) {
		if (!i) {
			if (n.flags & 524288) i = !0;
			else if (n.flags & 262144) break;
		}
		if (n.tag === 10) {
			var c = n.alternate;
			if (c === null) throw Error(A(387));
			if (((c = c.memoizedProps), c !== null)) {
				var r = n.type;
				rt(n.pendingProps.value, c.value) ||
					(e !== null ? e.push(r) : (e = [r]));
			}
		} else if (n === li.current) {
			if (((c = n.alternate), c === null)) throw Error(A(387));
			c.memoizedState.memoizedState !== n.memoizedState.memoizedState &&
				(e !== null ? e.push($l) : (e = [$l]));
		}
		n = n.return;
	}
	e !== null && kr(t, e, a, s), (t.flags |= 262144);
}
function fi(e) {
	for (e = e.firstContext; e !== null; ) {
		if (!rt(e.context._currentValue, e.memoizedValue)) return !0;
		e = e.next;
	}
	return !1;
}
function Ia(e) {
	(cs = e),
		(Pt = null),
		(e = e.dependencies),
		e !== null && (e.firstContext = null);
}
function qe(e) {
	return Bm(cs, e);
}
function Sn(e, t) {
	return cs === null && Ia(e), Bm(e, t);
}
function Bm(e, t) {
	var a = t._currentValue;
	if (((t = { context: t, memoizedValue: a, next: null }), Pt === null)) {
		if (e === null) throw Error(A(308));
		(Pt = t),
			(e.dependencies = { lanes: 0, firstContext: t }),
			(e.flags |= 524288);
	} else Pt = Pt.next = t;
	return a;
}
var Wg =
		typeof AbortController < "u"
			? AbortController
			: function () {
					var e = [],
						t = (this.signal = {
							aborted: !1,
							addEventListener: (a, s) => {
								e.push(s);
							},
						});
					this.abort = () => {
						(t.aborted = !0), e.forEach((a) => a());
					};
				},
	Pg = Oe.unstable_scheduleCallback,
	Ig = Oe.unstable_NormalPriority,
	Te = {
		$$typeof: Ft,
		Consumer: null,
		Provider: null,
		_currentValue: null,
		_currentValue2: null,
		_threadCount: 0,
	};
function Qo() {
	return { controller: new Wg(), data: new Map(), refCount: 0 };
}
function sn(e) {
	e.refCount--,
		e.refCount === 0 &&
			Pg(Ig, () => {
				e.controller.abort();
			});
}
var Cl = null,
	Br = 0,
	Bs = 0,
	Os = null;
function eb(e, t) {
	if (Cl === null) {
		var a = (Cl = []);
		(Br = 0),
			(Bs = pu()),
			(Os = {
				status: "pending",
				value: void 0,
				then: (s) => {
					a.push(s);
				},
			});
	}
	return Br++, t.then(fd, fd), t;
}
function fd() {
	if (--Br === 0 && Cl !== null) {
		Os !== null && (Os.status = "fulfilled");
		var e = Cl;
		(Cl = null), (Bs = 0), (Os = null);
		for (var t = 0; t < e.length; t++) (0, e[t])();
	}
}
function tb(e, t) {
	var a = [],
		s = {
			status: "pending",
			value: null,
			reason: null,
			then: (n) => {
				a.push(n);
			},
		};
	return (
		e.then(
			() => {
				(s.status = "fulfilled"), (s.value = t);
				for (var n = 0; n < a.length; n++) (0, a[n])(t);
			},
			(n) => {
				for (s.status = "rejected", s.reason = n, n = 0; n < a.length; n++)
					(0, a[n])(void 0);
			},
		),
		s
	);
}
var md = G.S;
G.S = (e, t) => {
	(Ph = lt()),
		typeof t == "object" &&
			t !== null &&
			typeof t.then == "function" &&
			eb(e, t),
		md !== null && md(e, t);
};
var Ja = Ht(null);
function Xo() {
	var e = Ja.current;
	return e !== null ? e : oe.pooledCache;
}
function Gn(e, t) {
	t === null ? de(Ja, Ja.current) : de(Ja, t.pool);
}
function qm() {
	var e = Xo();
	return e === null ? null : { parent: Te._currentValue, pool: e };
}
var Fs = Error(A(460)),
	Zo = Error(A(474)),
	Qi = Error(A(542)),
	mi = { then: () => {} };
function hd(e) {
	return (e = e.status), e === "fulfilled" || e === "rejected";
}
function Hm(e, t, a) {
	switch (
		((a = e[a]),
		a === void 0 ? e.push(t) : a !== t && (t.then(Wt, Wt), (t = a)),
		t.status)
	) {
		case "fulfilled":
			return t.value;
		case "rejected":
			throw ((e = t.reason), xd(e), e);
		default:
			if (typeof t.status == "string") t.then(Wt, Wt);
			else {
				if (((e = oe), e !== null && 100 < e.shellSuspendCounter))
					throw Error(A(482));
				(e = t),
					(e.status = "pending"),
					e.then(
						(s) => {
							if (t.status === "pending") {
								var n = t;
								(n.status = "fulfilled"), (n.value = s);
							}
						},
						(s) => {
							if (t.status === "pending") {
								var n = t;
								(n.status = "rejected"), (n.reason = s);
							}
						},
					);
			}
			switch (t.status) {
				case "fulfilled":
					return t.value;
				case "rejected":
					throw ((e = t.reason), xd(e), e);
			}
			throw ((Fa = t), Fs);
	}
}
function Xa(e) {
	try {
		var t = e._init;
		return t(e._payload);
	} catch (a) {
		throw a !== null && typeof a == "object" && typeof a.then == "function"
			? ((Fa = a), Fs)
			: a;
	}
}
var Fa = null;
function pd() {
	if (Fa === null) throw Error(A(459));
	var e = Fa;
	return (Fa = null), e;
}
function xd(e) {
	if (e === Fs || e === Qi) throw Error(A(483));
}
var Ds = null,
	Gl = 0;
function wn(e) {
	var t = Gl;
	return (Gl += 1), Ds === null && (Ds = []), Hm(Ds, e, t);
}
function ul(e, t) {
	(t = t.props.ref), (e.ref = t !== void 0 ? t : null);
}
function En(e, t) {
	throw t.$$typeof === Yx
		? Error(A(525))
		: ((e = Object.prototype.toString.call(t)),
			Error(
				A(
					31,
					e === "[object Object]"
						? "object with keys {" + Object.keys(t).join(", ") + "}"
						: e,
				),
			));
}
function Ym(e) {
	function t(d, p) {
		if (e) {
			var b = d.deletions;
			b === null ? ((d.deletions = [p]), (d.flags |= 16)) : b.push(p);
		}
	}
	function a(d, p) {
		if (!e) return null;
		for (; p !== null; ) t(d, p), (p = p.sibling);
		return null;
	}
	function s(d) {
		for (var p = new Map(); d !== null; )
			d.key !== null ? p.set(d.key, d) : p.set(d.index, d), (d = d.sibling);
		return p;
	}
	function n(d, p) {
		return (d = It(d, p)), (d.index = 0), (d.sibling = null), d;
	}
	function i(d, p, b) {
		return (
			(d.index = b),
			e
				? ((b = d.alternate),
					b !== null
						? ((b = b.index), b < p ? ((d.flags |= 67108866), p) : b)
						: ((d.flags |= 67108866), p))
				: ((d.flags |= 1048576), p)
		);
	}
	function c(d) {
		return e && d.alternate === null && (d.flags |= 67108866), d;
	}
	function r(d, p, b, v) {
		return p === null || p.tag !== 6
			? ((p = Lc(b, d.mode, v)), (p.return = d), p)
			: ((p = n(p, b)), (p.return = d), p);
	}
	function o(d, p, b, v) {
		var R = b.type;
		return R === xs
			? h(d, p, b.props.children, v, b.key)
			: p !== null &&
					(p.elementType === R ||
						(typeof R == "object" &&
							R !== null &&
							R.$$typeof === ha &&
							Xa(R) === p.type))
				? ((p = n(p, b.props)), ul(p, b), (p.return = d), p)
				: ((p = Yn(b.type, b.key, b.props, null, d.mode, v)),
					ul(p, b),
					(p.return = d),
					p);
	}
	function u(d, p, b, v) {
		return p === null ||
			p.tag !== 4 ||
			p.stateNode.containerInfo !== b.containerInfo ||
			p.stateNode.implementation !== b.implementation
			? ((p = kc(b, d.mode, v)), (p.return = d), p)
			: ((p = n(p, b.children || [])), (p.return = d), p);
	}
	function h(d, p, b, v, R) {
		return p === null || p.tag !== 7
			? ((p = Ka(b, d.mode, v, R)), (p.return = d), p)
			: ((p = n(p, b)), (p.return = d), p);
	}
	function m(d, p, b) {
		if (
			(typeof p == "string" && p !== "") ||
			typeof p == "number" ||
			typeof p == "bigint"
		)
			return (p = Lc("" + p, d.mode, b)), (p.return = d), p;
		if (typeof p == "object" && p !== null) {
			switch (p.$$typeof) {
				case gn:
					return (
						(b = Yn(p.type, p.key, p.props, null, d.mode, b)),
						ul(b, p),
						(b.return = d),
						b
					);
				case xl:
					return (p = kc(p, d.mode, b)), (p.return = d), p;
				case ha:
					return (p = Xa(p)), m(d, p, b);
			}
			if (gl(p) || cl(p))
				return (p = Ka(p, d.mode, b, null)), (p.return = d), p;
			if (typeof p.then == "function") return m(d, wn(p), b);
			if (p.$$typeof === Ft) return m(d, Sn(d, p), b);
			En(d, p);
		}
		return null;
	}
	function x(d, p, b, v) {
		var R = p !== null ? p.key : null;
		if (
			(typeof b == "string" && b !== "") ||
			typeof b == "number" ||
			typeof b == "bigint"
		)
			return R !== null ? null : r(d, p, "" + b, v);
		if (typeof b == "object" && b !== null) {
			switch (b.$$typeof) {
				case gn:
					return b.key === R ? o(d, p, b, v) : null;
				case xl:
					return b.key === R ? u(d, p, b, v) : null;
				case ha:
					return (b = Xa(b)), x(d, p, b, v);
			}
			if (gl(b) || cl(b)) return R !== null ? null : h(d, p, b, v, null);
			if (typeof b.then == "function") return x(d, p, wn(b), v);
			if (b.$$typeof === Ft) return x(d, p, Sn(d, b), v);
			En(d, b);
		}
		return null;
	}
	function g(d, p, b, v, R) {
		if (
			(typeof v == "string" && v !== "") ||
			typeof v == "number" ||
			typeof v == "bigint"
		)
			return (d = d.get(b) || null), r(p, d, "" + v, R);
		if (typeof v == "object" && v !== null) {
			switch (v.$$typeof) {
				case gn:
					return (d = d.get(v.key === null ? b : v.key) || null), o(p, d, v, R);
				case xl:
					return (d = d.get(v.key === null ? b : v.key) || null), u(p, d, v, R);
				case ha:
					return (v = Xa(v)), g(d, p, b, v, R);
			}
			if (gl(v) || cl(v)) return (d = d.get(b) || null), h(p, d, v, R, null);
			if (typeof v.then == "function") return g(d, p, b, wn(v), R);
			if (v.$$typeof === Ft) return g(d, p, b, Sn(p, v), R);
			En(p, v);
		}
		return null;
	}
	function N(d, p, b, v) {
		for (
			var R = null, T = null, D = p, L = (p = 0), S = null;
			D !== null && L < b.length;
			L++
		) {
			D.index > L ? ((S = D), (D = null)) : (S = D.sibling);
			var z = x(d, D, b[L], v);
			if (z === null) {
				D === null && (D = S);
				break;
			}
			e && D && z.alternate === null && t(d, D),
				(p = i(z, p, L)),
				T === null ? (R = z) : (T.sibling = z),
				(T = z),
				(D = S);
		}
		if (L === b.length) return a(d, D), I && Kt(d, L), R;
		if (D === null) {
			for (; L < b.length; L++)
				(D = m(d, b[L], v)),
					D !== null &&
						((p = i(D, p, L)), T === null ? (R = D) : (T.sibling = D), (T = D));
			return I && Kt(d, L), R;
		}
		for (D = s(D); L < b.length; L++)
			(S = g(D, d, L, b[L], v)),
				S !== null &&
					(e && S.alternate !== null && D.delete(S.key === null ? L : S.key),
					(p = i(S, p, L)),
					T === null ? (R = S) : (T.sibling = S),
					(T = S));
		return e && D.forEach((H) => t(d, H)), I && Kt(d, L), R;
	}
	function E(d, p, b, v) {
		if (b == null) throw Error(A(151));
		for (
			var R = null, T = null, D = p, L = (p = 0), S = null, z = b.next();
			D !== null && !z.done;
			L++, z = b.next()
		) {
			D.index > L ? ((S = D), (D = null)) : (S = D.sibling);
			var H = x(d, D, z.value, v);
			if (H === null) {
				D === null && (D = S);
				break;
			}
			e && D && H.alternate === null && t(d, D),
				(p = i(H, p, L)),
				T === null ? (R = H) : (T.sibling = H),
				(T = H),
				(D = S);
		}
		if (z.done) return a(d, D), I && Kt(d, L), R;
		if (D === null) {
			for (; !z.done; L++, z = b.next())
				(z = m(d, z.value, v)),
					z !== null &&
						((p = i(z, p, L)), T === null ? (R = z) : (T.sibling = z), (T = z));
			return I && Kt(d, L), R;
		}
		for (D = s(D); !z.done; L++, z = b.next())
			(z = g(D, d, L, z.value, v)),
				z !== null &&
					(e && z.alternate !== null && D.delete(z.key === null ? L : z.key),
					(p = i(z, p, L)),
					T === null ? (R = z) : (T.sibling = z),
					(T = z));
		return e && D.forEach((w) => t(d, w)), I && Kt(d, L), R;
	}
	function j(d, p, b, v) {
		if (
			(typeof b == "object" &&
				b !== null &&
				b.type === xs &&
				b.key === null &&
				(b = b.props.children),
			typeof b == "object" && b !== null)
		) {
			switch (b.$$typeof) {
				case gn:
					e: {
						for (var R = b.key; p !== null; ) {
							if (p.key === R) {
								if (((R = b.type), R === xs)) {
									if (p.tag === 7) {
										a(d, p.sibling),
											(v = n(p, b.props.children)),
											(v.return = d),
											(d = v);
										break e;
									}
								} else if (
									p.elementType === R ||
									(typeof R == "object" &&
										R !== null &&
										R.$$typeof === ha &&
										Xa(R) === p.type)
								) {
									a(d, p.sibling),
										(v = n(p, b.props)),
										ul(v, b),
										(v.return = d),
										(d = v);
									break e;
								}
								a(d, p);
								break;
							} else t(d, p);
							p = p.sibling;
						}
						b.type === xs
							? ((v = Ka(b.props.children, d.mode, v, b.key)),
								(v.return = d),
								(d = v))
							: ((v = Yn(b.type, b.key, b.props, null, d.mode, v)),
								ul(v, b),
								(v.return = d),
								(d = v));
					}
					return c(d);
				case xl:
					e: {
						for (R = b.key; p !== null; ) {
							if (p.key === R)
								if (
									p.tag === 4 &&
									p.stateNode.containerInfo === b.containerInfo &&
									p.stateNode.implementation === b.implementation
								) {
									a(d, p.sibling),
										(v = n(p, b.children || [])),
										(v.return = d),
										(d = v);
									break e;
								} else {
									a(d, p);
									break;
								}
							else t(d, p);
							p = p.sibling;
						}
						(v = kc(b, d.mode, v)), (v.return = d), (d = v);
					}
					return c(d);
				case ha:
					return (b = Xa(b)), j(d, p, b, v);
			}
			if (gl(b)) return N(d, p, b, v);
			if (cl(b)) {
				if (((R = cl(b)), typeof R != "function")) throw Error(A(150));
				return (b = R.call(b)), E(d, p, b, v);
			}
			if (typeof b.then == "function") return j(d, p, wn(b), v);
			if (b.$$typeof === Ft) return j(d, p, Sn(d, b), v);
			En(d, b);
		}
		return (typeof b == "string" && b !== "") ||
			typeof b == "number" ||
			typeof b == "bigint"
			? ((b = "" + b),
				p !== null && p.tag === 6
					? (a(d, p.sibling), (v = n(p, b)), (v.return = d), (d = v))
					: (a(d, p), (v = Lc(b, d.mode, v)), (v.return = d), (d = v)),
				c(d))
			: a(d, p);
	}
	return (d, p, b, v) => {
		try {
			Gl = 0;
			var R = j(d, p, b, v);
			return (Ds = null), R;
		} catch (D) {
			if (D === Fs || D === Qi) throw D;
			var T = at(29, D, null, d.mode);
			return (T.lanes = v), (T.return = d), T;
		} finally {
		}
	};
}
var es = Ym(!0),
	Gm = Ym(!1),
	pa = !1;
function $o(e) {
	e.updateQueue = {
		baseState: e.memoizedState,
		firstBaseUpdate: null,
		lastBaseUpdate: null,
		shared: { pending: null, lanes: 0, hiddenCallbacks: null },
		callbacks: null,
	};
}
function qr(e, t) {
	(e = e.updateQueue),
		t.updateQueue === e &&
			(t.updateQueue = {
				baseState: e.baseState,
				firstBaseUpdate: e.firstBaseUpdate,
				lastBaseUpdate: e.lastBaseUpdate,
				shared: e.shared,
				callbacks: null,
			});
}
function Ta(e) {
	return { lane: e, tag: 0, payload: null, callback: null, next: null };
}
function _a(e, t, a) {
	var s = e.updateQueue;
	if (s === null) return null;
	if (((s = s.shared), ee & 2)) {
		var n = s.pending;
		return (
			n === null ? (t.next = t) : ((t.next = n.next), (n.next = t)),
			(s.pending = t),
			(t = ui(e)),
			Mm(e, null, a),
			t
		);
	}
	return Vi(e, s, t, a), ui(e);
}
function Tl(e, t, a) {
	if (
		((t = t.updateQueue), t !== null && ((t = t.shared), (a & 4194048) !== 0))
	) {
		var s = t.lanes;
		(s &= e.pendingLanes), (a |= s), (t.lanes = a), im(e, a);
	}
}
function qc(e, t) {
	var a = e.updateQueue,
		s = e.alternate;
	if (s !== null && ((s = s.updateQueue), a === s)) {
		var n = null,
			i = null;
		if (((a = a.firstBaseUpdate), a !== null)) {
			do {
				var c = {
					lane: a.lane,
					tag: a.tag,
					payload: a.payload,
					callback: null,
					next: null,
				};
				i === null ? (n = i = c) : (i = i.next = c), (a = a.next);
			} while (a !== null);
			i === null ? (n = i = t) : (i = i.next = t);
		} else n = i = t;
		(a = {
			baseState: s.baseState,
			firstBaseUpdate: n,
			lastBaseUpdate: i,
			shared: s.shared,
			callbacks: s.callbacks,
		}),
			(e.updateQueue = a);
		return;
	}
	(e = a.lastBaseUpdate),
		e === null ? (a.firstBaseUpdate = t) : (e.next = t),
		(a.lastBaseUpdate = t);
}
var Hr = !1;
function _l() {
	if (Hr) {
		var e = Os;
		if (e !== null) throw e;
	}
}
function Al(e, t, a, s) {
	Hr = !1;
	var n = e.updateQueue;
	pa = !1;
	var i = n.firstBaseUpdate,
		c = n.lastBaseUpdate,
		r = n.shared.pending;
	if (r !== null) {
		n.shared.pending = null;
		var o = r,
			u = o.next;
		(o.next = null), c === null ? (i = u) : (c.next = u), (c = o);
		var h = e.alternate;
		h !== null &&
			((h = h.updateQueue),
			(r = h.lastBaseUpdate),
			r !== c &&
				(r === null ? (h.firstBaseUpdate = u) : (r.next = u),
				(h.lastBaseUpdate = o)));
	}
	if (i !== null) {
		var m = n.baseState;
		(c = 0), (h = u = o = null), (r = i);
		do {
			var x = r.lane & -536870913,
				g = x !== r.lane;
			if (g ? (W & x) === x : (s & x) === x) {
				x !== 0 && x === Bs && (Hr = !0),
					h !== null &&
						(h = h.next =
							{
								lane: 0,
								tag: r.tag,
								payload: r.payload,
								callback: null,
								next: null,
							});
				e: {
					var N = e,
						E = r;
					x = t;
					var j = a;
					switch (E.tag) {
						case 1:
							if (((N = E.payload), typeof N == "function")) {
								m = N.call(j, m, x);
								break e;
							}
							m = N;
							break e;
						case 3:
							N.flags = (N.flags & -65537) | 128;
						case 0:
							if (
								((N = E.payload),
								(x = typeof N == "function" ? N.call(j, m, x) : N),
								x == null)
							)
								break e;
							m = ge({}, m, x);
							break e;
						case 2:
							pa = !0;
					}
				}
				(x = r.callback),
					x !== null &&
						((e.flags |= 64),
						g && (e.flags |= 8192),
						(g = n.callbacks),
						g === null ? (n.callbacks = [x]) : g.push(x));
			} else
				(g = {
					lane: x,
					tag: r.tag,
					payload: r.payload,
					callback: r.callback,
					next: null,
				}),
					h === null ? ((u = h = g), (o = m)) : (h = h.next = g),
					(c |= x);
			if (((r = r.next), r === null)) {
				if (((r = n.shared.pending), r === null)) break;
				(g = r),
					(r = g.next),
					(g.next = null),
					(n.lastBaseUpdate = g),
					(n.shared.pending = null);
			}
		} while (!0);
		h === null && (o = m),
			(n.baseState = o),
			(n.firstBaseUpdate = u),
			(n.lastBaseUpdate = h),
			i === null && (n.shared.lanes = 0),
			(Ba |= c),
			(e.lanes = c),
			(e.memoizedState = m);
	}
}
function Vm(e, t) {
	if (typeof e != "function") throw Error(A(191, e));
	e.call(t);
}
function Qm(e, t) {
	var a = e.callbacks;
	if (a !== null)
		for (e.callbacks = null, e = 0; e < a.length; e++) Vm(a[e], t);
}
var qs = Ht(null),
	hi = Ht(0);
function gd(e, t) {
	(e = ia), de(hi, e), de(qs, t), (ia = e | t.baseLanes);
}
function Yr() {
	de(hi, ia), de(qs, qs.current);
}
function Ko() {
	(ia = hi.current), ze(qs), ze(hi);
}
var ot = Ht(null),
	Nt = null;
function ga(e) {
	var t = e.alternate;
	de(Ne, Ne.current & 1),
		de(ot, e),
		Nt === null &&
			(t === null || qs.current !== null || t.memoizedState !== null) &&
			(Nt = e);
}
function Gr(e) {
	de(Ne, Ne.current), de(ot, e), Nt === null && (Nt = e);
}
function Xm(e) {
	e.tag === 22
		? (de(Ne, Ne.current), de(ot, e), Nt === null && (Nt = e))
		: ba();
}
function ba() {
	de(Ne, Ne.current), de(ot, ot.current);
}
function tt(e) {
	ze(ot), Nt === e && (Nt = null), ze(Ne);
}
var Ne = Ht(0);
function pi(e) {
	for (var t = e; t !== null; ) {
		if (t.tag === 13) {
			var a = t.memoizedState;
			if (a !== null && ((a = a.dehydrated), a === null || co(a) || ro(a)))
				return t;
		} else if (
			t.tag === 19 &&
			(t.memoizedProps.revealOrder === "forwards" ||
				t.memoizedProps.revealOrder === "backwards" ||
				t.memoizedProps.revealOrder === "unstable_legacy-backwards" ||
				t.memoizedProps.revealOrder === "together")
		) {
			if (t.flags & 128) return t;
		} else if (t.child !== null) {
			(t.child.return = t), (t = t.child);
			continue;
		}
		if (t === e) break;
		for (; t.sibling === null; ) {
			if (t.return === null || t.return === e) return null;
			t = t.return;
		}
		(t.sibling.return = t.return), (t = t.sibling);
	}
	return null;
}
var sa = 0,
	$ = null,
	re = null,
	Ee = null,
	xi = !1,
	Ms = !1,
	ts = !1,
	gi = 0,
	Vl = 0,
	zs = null,
	ab = 0;
function ve() {
	throw Error(A(321));
}
function Jo(e, t) {
	if (t === null) return !1;
	for (var a = 0; a < t.length && a < e.length; a++)
		if (!rt(e[a], t[a])) return !1;
	return !0;
}
function Fo(e, t, a, s, n, i) {
	return (
		(sa = i),
		($ = t),
		(t.memoizedState = null),
		(t.updateQueue = null),
		(t.lanes = 0),
		(G.H = e === null || e.memoizedState === null ? Nh : cu),
		(ts = !1),
		(i = a(s, n)),
		(ts = !1),
		Ms && (i = $m(t, a, s, n)),
		Zm(e),
		i
	);
}
function Zm(e) {
	G.H = Ql;
	var t = re !== null && re.next !== null;
	if (((sa = 0), (Ee = re = $ = null), (xi = !1), (Vl = 0), (zs = null), t))
		throw Error(A(300));
	e === null || _e || ((e = e.dependencies), e !== null && fi(e) && (_e = !0));
}
function $m(e, t, a, s) {
	$ = e;
	var n = 0;
	do {
		if ((Ms && (zs = null), (Vl = 0), (Ms = !1), 25 <= n)) throw Error(A(301));
		if (((n += 1), (Ee = re = null), e.updateQueue != null)) {
			var i = e.updateQueue;
			(i.lastEffect = null),
				(i.events = null),
				(i.stores = null),
				i.memoCache != null && (i.memoCache.index = 0);
		}
		(G.H = Sh), (i = t(a, s));
	} while (Ms);
	return i;
}
function sb() {
	var e = G.H,
		t = e.useState()[0];
	return (
		(t = typeof t.then == "function" ? ln(t) : t),
		(e = e.useState()[0]),
		(re !== null ? re.memoizedState : null) !== e && ($.flags |= 1024),
		t
	);
}
function Wo() {
	var e = gi !== 0;
	return (gi = 0), e;
}
function Po(e, t, a) {
	(t.updateQueue = e.updateQueue), (t.flags &= -2053), (e.lanes &= ~a);
}
function Io(e) {
	if (xi) {
		for (e = e.memoizedState; e !== null; ) {
			var t = e.queue;
			t !== null && (t.pending = null), (e = e.next);
		}
		xi = !1;
	}
	(sa = 0), (Ee = re = $ = null), (Ms = !1), (Vl = gi = 0), (zs = null);
}
function Ge() {
	var e = {
		memoizedState: null,
		baseState: null,
		baseQueue: null,
		queue: null,
		next: null,
	};
	return Ee === null ? ($.memoizedState = Ee = e) : (Ee = Ee.next = e), Ee;
}
function Se() {
	if (re === null) {
		var e = $.alternate;
		e = e !== null ? e.memoizedState : null;
	} else e = re.next;
	var t = Ee === null ? $.memoizedState : Ee.next;
	if (t !== null) (Ee = t), (re = e);
	else {
		if (e === null) throw $.alternate === null ? Error(A(467)) : Error(A(310));
		(re = e),
			(e = {
				memoizedState: re.memoizedState,
				baseState: re.baseState,
				baseQueue: re.baseQueue,
				queue: re.queue,
				next: null,
			}),
			Ee === null ? ($.memoizedState = Ee = e) : (Ee = Ee.next = e);
	}
	return Ee;
}
function Xi() {
	return { lastEffect: null, events: null, stores: null, memoCache: null };
}
function ln(e) {
	var t = Vl;
	return (
		(Vl += 1),
		zs === null && (zs = []),
		(e = Hm(zs, e, t)),
		(t = $),
		(Ee === null ? t.memoizedState : Ee.next) === null &&
			((t = t.alternate),
			(G.H = t === null || t.memoizedState === null ? Nh : cu)),
		e
	);
}
function Zi(e) {
	if (e !== null && typeof e == "object") {
		if (typeof e.then == "function") return ln(e);
		if (e.$$typeof === Ft) return qe(e);
	}
	throw Error(A(438, String(e)));
}
function eu(e) {
	var t = null,
		a = $.updateQueue;
	if ((a !== null && (t = a.memoCache), t == null)) {
		var s = $.alternate;
		s !== null &&
			((s = s.updateQueue),
			s !== null &&
				((s = s.memoCache),
				s != null && (t = { data: s.data.map((n) => n.slice()), index: 0 })));
	}
	if (
		(t == null && (t = { data: [], index: 0 }),
		a === null && ((a = Xi()), ($.updateQueue = a)),
		(a.memoCache = t),
		(a = t.data[t.index]),
		a === void 0)
	)
		for (a = t.data[t.index] = Array(e), s = 0; s < e; s++) a[s] = Gx;
	return t.index++, a;
}
function la(e, t) {
	return typeof t == "function" ? t(e) : t;
}
function Vn(e) {
	var t = Se();
	return tu(t, re, e);
}
function tu(e, t, a) {
	var s = e.queue;
	if (s === null) throw Error(A(311));
	s.lastRenderedReducer = a;
	var n = e.baseQueue,
		i = s.pending;
	if (i !== null) {
		if (n !== null) {
			var c = n.next;
			(n.next = i.next), (i.next = c);
		}
		(t.baseQueue = n = i), (s.pending = null);
	}
	if (((i = e.baseState), n === null)) e.memoizedState = i;
	else {
		t = n.next;
		var r = (c = null),
			o = null,
			u = t,
			h = !1;
		do {
			var m = u.lane & -536870913;
			if (m !== u.lane ? (W & m) === m : (sa & m) === m) {
				var x = u.revertLane;
				if (x === 0)
					o !== null &&
						(o = o.next =
							{
								lane: 0,
								revertLane: 0,
								gesture: null,
								action: u.action,
								hasEagerState: u.hasEagerState,
								eagerState: u.eagerState,
								next: null,
							}),
						m === Bs && (h = !0);
				else if ((sa & x) === x) {
					(u = u.next), x === Bs && (h = !0);
					continue;
				} else
					(m = {
						lane: 0,
						revertLane: u.revertLane,
						gesture: null,
						action: u.action,
						hasEagerState: u.hasEagerState,
						eagerState: u.eagerState,
						next: null,
					}),
						o === null ? ((r = o = m), (c = i)) : (o = o.next = m),
						($.lanes |= x),
						(Ba |= x);
				(m = u.action),
					ts && a(i, m),
					(i = u.hasEagerState ? u.eagerState : a(i, m));
			} else
				(x = {
					lane: m,
					revertLane: u.revertLane,
					gesture: u.gesture,
					action: u.action,
					hasEagerState: u.hasEagerState,
					eagerState: u.eagerState,
					next: null,
				}),
					o === null ? ((r = o = x), (c = i)) : (o = o.next = x),
					($.lanes |= m),
					(Ba |= m);
			u = u.next;
		} while (u !== null && u !== t);
		if (
			(o === null ? (c = i) : (o.next = r),
			!rt(i, e.memoizedState) && ((_e = !0), h && ((a = Os), a !== null)))
		)
			throw a;
		(e.memoizedState = i),
			(e.baseState = c),
			(e.baseQueue = o),
			(s.lastRenderedState = i);
	}
	return n === null && (s.lanes = 0), [e.memoizedState, s.dispatch];
}
function Hc(e) {
	var t = Se(),
		a = t.queue;
	if (a === null) throw Error(A(311));
	a.lastRenderedReducer = e;
	var s = a.dispatch,
		n = a.pending,
		i = t.memoizedState;
	if (n !== null) {
		a.pending = null;
		var c = (n = n.next);
		do (i = e(i, c.action)), (c = c.next);
		while (c !== n);
		rt(i, t.memoizedState) || (_e = !0),
			(t.memoizedState = i),
			t.baseQueue === null && (t.baseState = i),
			(a.lastRenderedState = i);
	}
	return [i, s];
}
function Km(e, t, a) {
	var s = $,
		n = Se(),
		i = I;
	if (i) {
		if (a === void 0) throw Error(A(407));
		a = a();
	} else a = t();
	var c = !rt((re || n).memoizedState, a);
	if (
		(c && ((n.memoizedState = a), (_e = !0)),
		(n = n.queue),
		au(Wm.bind(null, s, n, e), [e]),
		n.getSnapshot !== t || c || (Ee !== null && Ee.memoizedState.tag & 1))
	) {
		if (
			((s.flags |= 2048),
			Hs(9, { destroy: void 0 }, Fm.bind(null, s, n, a, t), null),
			oe === null)
		)
			throw Error(A(349));
		i || sa & 127 || Jm(s, t, a);
	}
	return a;
}
function Jm(e, t, a) {
	(e.flags |= 16384),
		(e = { getSnapshot: t, value: a }),
		(t = $.updateQueue),
		t === null
			? ((t = Xi()), ($.updateQueue = t), (t.stores = [e]))
			: ((a = t.stores), a === null ? (t.stores = [e]) : a.push(e));
}
function Fm(e, t, a, s) {
	(t.value = a), (t.getSnapshot = s), Pm(t) && Im(e);
}
function Wm(e, t, a) {
	return a(() => {
		Pm(t) && Im(e);
	});
}
function Pm(e) {
	var t = e.getSnapshot;
	e = e.value;
	try {
		var a = t();
		return !rt(e, a);
	} catch {
		return !0;
	}
}
function Im(e) {
	var t = is(e, 2);
	t !== null && Fe(t, e, 2);
}
function Vr(e) {
	var t = Ge();
	if (typeof e == "function") {
		var a = e;
		if (((e = a()), ts)) {
			va(!0);
			try {
				a();
			} finally {
				va(!1);
			}
		}
	}
	return (
		(t.memoizedState = t.baseState = e),
		(t.queue = {
			pending: null,
			lanes: 0,
			dispatch: null,
			lastRenderedReducer: la,
			lastRenderedState: e,
		}),
		t
	);
}
function eh(e, t, a, s) {
	return (e.baseState = a), tu(e, re, typeof s == "function" ? s : la);
}
function lb(e, t, a, s, n) {
	if (Ki(e)) throw Error(A(485));
	if (((e = t.action), e !== null)) {
		var i = {
			payload: n,
			action: e,
			next: null,
			isTransition: !0,
			status: "pending",
			value: null,
			reason: null,
			listeners: [],
			then: (c) => {
				i.listeners.push(c);
			},
		};
		G.T !== null ? a(!0) : (i.isTransition = !1),
			s(i),
			(a = t.pending),
			a === null
				? ((i.next = t.pending = i), th(t, i))
				: ((i.next = a.next), (t.pending = a.next = i));
	}
}
function th(e, t) {
	var a = t.action,
		s = t.payload,
		n = e.state;
	if (t.isTransition) {
		var i = G.T,
			c = {};
		G.T = c;
		try {
			var r = a(n, s),
				o = G.S;
			o !== null && o(c, r), bd(e, t, r);
		} catch (u) {
			Qr(e, t, u);
		} finally {
			i !== null && c.types !== null && (i.types = c.types), (G.T = i);
		}
	} else
		try {
			(i = a(n, s)), bd(e, t, i);
		} catch (u) {
			Qr(e, t, u);
		}
}
function bd(e, t, a) {
	a !== null && typeof a == "object" && typeof a.then == "function"
		? a.then(
				(s) => {
					yd(e, t, s);
				},
				(s) => Qr(e, t, s),
			)
		: yd(e, t, a);
}
function yd(e, t, a) {
	(t.status = "fulfilled"),
		(t.value = a),
		ah(t),
		(e.state = a),
		(t = e.pending),
		t !== null &&
			((a = t.next),
			a === t ? (e.pending = null) : ((a = a.next), (t.next = a), th(e, a)));
}
function Qr(e, t, a) {
	var s = e.pending;
	if (((e.pending = null), s !== null)) {
		s = s.next;
		do (t.status = "rejected"), (t.reason = a), ah(t), (t = t.next);
		while (t !== s);
	}
	e.action = null;
}
function ah(e) {
	e = e.listeners;
	for (var t = 0; t < e.length; t++) (0, e[t])();
}
function sh(e, t) {
	return t;
}
function vd(e, t) {
	if (I) {
		var a = oe.formState;
		if (a !== null) {
			e: {
				var s = $;
				if (I) {
					if (pe) {
						t: {
							for (var n = pe, i = jt; n.nodeType !== 8; ) {
								if (!i) {
									n = null;
									break t;
								}
								if (((n = St(n.nextSibling)), n === null)) {
									n = null;
									break t;
								}
							}
							(i = n.data), (n = i === "F!" || i === "F" ? n : null);
						}
						if (n) {
							(pe = St(n.nextSibling)), (s = n.data === "F!");
							break e;
						}
					}
					La(s);
				}
				s = !1;
			}
			s && (t = a[0]);
		}
	}
	return (
		(a = Ge()),
		(a.memoizedState = a.baseState = t),
		(s = {
			pending: null,
			lanes: 0,
			dispatch: null,
			lastRenderedReducer: sh,
			lastRenderedState: t,
		}),
		(a.queue = s),
		(a = yh.bind(null, $, s)),
		(s.dispatch = a),
		(s = Vr(!1)),
		(i = iu.bind(null, $, !1, s.queue)),
		(s = Ge()),
		(n = { state: t, dispatch: null, action: e, pending: null }),
		(s.queue = n),
		(a = lb.bind(null, $, n, i, a)),
		(n.dispatch = a),
		(s.memoizedState = e),
		[t, a, !1]
	);
}
function jd(e) {
	var t = Se();
	return lh(t, re, e);
}
function lh(e, t, a) {
	if (
		((t = tu(e, t, sh)[0]),
		(e = Vn(la)[0]),
		typeof t == "object" && t !== null && typeof t.then == "function")
	)
		try {
			var s = ln(t);
		} catch (c) {
			throw c === Fs ? Qi : c;
		}
	else s = t;
	t = Se();
	var n = t.queue,
		i = n.dispatch;
	return (
		a !== t.memoizedState &&
			(($.flags |= 2048),
			Hs(9, { destroy: void 0 }, nb.bind(null, n, a), null)),
		[s, i, e]
	);
}
function nb(e, t) {
	e.action = t;
}
function Nd(e) {
	var t = Se(),
		a = re;
	if (a !== null) return lh(t, a, e);
	Se(), (t = t.memoizedState), (a = Se());
	var s = a.queue.dispatch;
	return (a.memoizedState = e), [t, s, !1];
}
function Hs(e, t, a, s) {
	return (
		(e = { tag: e, create: a, deps: s, inst: t, next: null }),
		(t = $.updateQueue),
		t === null && ((t = Xi()), ($.updateQueue = t)),
		(a = t.lastEffect),
		a === null
			? (t.lastEffect = e.next = e)
			: ((s = a.next), (a.next = e), (e.next = s), (t.lastEffect = e)),
		e
	);
}
function nh() {
	return Se().memoizedState;
}
function Qn(e, t, a, s) {
	var n = Ge();
	($.flags |= e),
		(n.memoizedState = Hs(
			1 | t,
			{ destroy: void 0 },
			a,
			s === void 0 ? null : s,
		));
}
function $i(e, t, a, s) {
	var n = Se();
	s = s === void 0 ? null : s;
	var i = n.memoizedState.inst;
	re !== null && s !== null && Jo(s, re.memoizedState.deps)
		? (n.memoizedState = Hs(t, i, a, s))
		: (($.flags |= e), (n.memoizedState = Hs(1 | t, i, a, s)));
}
function Sd(e, t) {
	Qn(8390656, 8, e, t);
}
function au(e, t) {
	$i(2048, 8, e, t);
}
function ib(e) {
	$.flags |= 4;
	var t = $.updateQueue;
	if (t === null) (t = Xi()), ($.updateQueue = t), (t.events = [e]);
	else {
		var a = t.events;
		a === null ? (t.events = [e]) : a.push(e);
	}
}
function ih(e) {
	var t = Se().memoizedState;
	return (
		ib({ ref: t, nextImpl: e }),
		function () {
			if (ee & 2) throw Error(A(440));
			return t.impl.apply(void 0, arguments);
		}
	);
}
function ch(e, t) {
	return $i(4, 2, e, t);
}
function rh(e, t) {
	return $i(4, 4, e, t);
}
function oh(e, t) {
	if (typeof t == "function") {
		e = e();
		var a = t(e);
		return () => {
			typeof a == "function" ? a() : t(null);
		};
	}
	if (t != null)
		return (
			(e = e()),
			(t.current = e),
			() => {
				t.current = null;
			}
		);
}
function uh(e, t, a) {
	(a = a != null ? a.concat([e]) : null), $i(4, 4, oh.bind(null, t, e), a);
}
function su() {}
function dh(e, t) {
	var a = Se();
	t = t === void 0 ? null : t;
	var s = a.memoizedState;
	return t !== null && Jo(t, s[1]) ? s[0] : ((a.memoizedState = [e, t]), e);
}
function fh(e, t) {
	var a = Se();
	t = t === void 0 ? null : t;
	var s = a.memoizedState;
	if (t !== null && Jo(t, s[1])) return s[0];
	if (((s = e()), ts)) {
		va(!0);
		try {
			e();
		} finally {
			va(!1);
		}
	}
	return (a.memoizedState = [s, t]), s;
}
function lu(e, t, a) {
	return a === void 0 || (sa & 1073741824 && !(W & 261930))
		? (e.memoizedState = t)
		: ((e.memoizedState = a), (e = ep()), ($.lanes |= e), (Ba |= e), a);
}
function mh(e, t, a, s) {
	return rt(a, t)
		? a
		: qs.current !== null
			? ((e = lu(e, a, s)), rt(e, t) || (_e = !0), e)
			: !(sa & 42) || (sa & 1073741824 && !(W & 261930))
				? ((_e = !0), (e.memoizedState = a))
				: ((e = ep()), ($.lanes |= e), (Ba |= e), t);
}
function hh(e, t, a, s, n) {
	var i = te.p;
	te.p = i !== 0 && 8 > i ? i : 8;
	var c = G.T,
		r = {};
	(G.T = r), iu(e, !1, t, a);
	try {
		var o = n(),
			u = G.S;
		if (
			(u !== null && u(r, o),
			o !== null && typeof o == "object" && typeof o.then == "function")
		) {
			var h = tb(o, s);
			Rl(e, t, h, ct(e));
		} else Rl(e, t, s, ct(e));
	} catch (m) {
		Rl(e, t, { then: () => {}, status: "rejected", reason: m }, ct());
	} finally {
		(te.p = i),
			c !== null && r.types !== null && (c.types = r.types),
			(G.T = c);
	}
}
function cb() {}
function Xr(e, t, a, s) {
	if (e.tag !== 5) throw Error(A(476));
	var n = ph(e).queue;
	hh(e, n, t, $a, a === null ? cb : () => (xh(e), a(s)));
}
function ph(e) {
	var t = e.memoizedState;
	if (t !== null) return t;
	t = {
		memoizedState: $a,
		baseState: $a,
		baseQueue: null,
		queue: {
			pending: null,
			lanes: 0,
			dispatch: null,
			lastRenderedReducer: la,
			lastRenderedState: $a,
		},
		next: null,
	};
	var a = {};
	return (
		(t.next = {
			memoizedState: a,
			baseState: a,
			baseQueue: null,
			queue: {
				pending: null,
				lanes: 0,
				dispatch: null,
				lastRenderedReducer: la,
				lastRenderedState: a,
			},
			next: null,
		}),
		(e.memoizedState = t),
		(e = e.alternate),
		e !== null && (e.memoizedState = t),
		t
	);
}
function xh(e) {
	var t = ph(e);
	t.next === null && (t = e.alternate.memoizedState),
		Rl(e, t.next.queue, {}, ct());
}
function nu() {
	return qe($l);
}
function gh() {
	return Se().memoizedState;
}
function bh() {
	return Se().memoizedState;
}
function rb(e) {
	for (var t = e.return; t !== null; ) {
		switch (t.tag) {
			case 24:
			case 3: {
				var a = ct();
				e = Ta(a);
				var s = _a(t, e, a);
				s !== null && (Fe(s, t, a), Tl(s, t, a)),
					(t = { cache: Qo() }),
					(e.payload = t);
				return;
			}
		}
		t = t.return;
	}
}
function ob(e, t, a) {
	var s = ct();
	(a = {
		lane: s,
		revertLane: 0,
		gesture: null,
		action: a,
		hasEagerState: !1,
		eagerState: null,
		next: null,
	}),
		Ki(e)
			? vh(t, a)
			: ((a = Ho(e, t, a, s)), a !== null && (Fe(a, e, s), jh(a, t, s)));
}
function yh(e, t, a) {
	var s = ct();
	Rl(e, t, a, s);
}
function Rl(e, t, a, s) {
	var n = {
		lane: s,
		revertLane: 0,
		gesture: null,
		action: a,
		hasEagerState: !1,
		eagerState: null,
		next: null,
	};
	if (Ki(e)) vh(t, n);
	else {
		var i = e.alternate;
		if (
			e.lanes === 0 &&
			(i === null || i.lanes === 0) &&
			((i = t.lastRenderedReducer), i !== null)
		)
			try {
				var c = t.lastRenderedState,
					r = i(c, a);
				if (((n.hasEagerState = !0), (n.eagerState = r), rt(r, c)))
					return Vi(e, t, n, 0), oe === null && Gi(), !1;
			} catch {
			} finally {
			}
		if (((a = Ho(e, t, n, s)), a !== null)) return Fe(a, e, s), jh(a, t, s), !0;
	}
	return !1;
}
function iu(e, t, a, s) {
	if (
		((s = {
			lane: 2,
			revertLane: pu(),
			gesture: null,
			action: s,
			hasEagerState: !1,
			eagerState: null,
			next: null,
		}),
		Ki(e))
	) {
		if (t) throw Error(A(479));
	} else (t = Ho(e, a, s, 2)), t !== null && Fe(t, e, 2);
}
function Ki(e) {
	var t = e.alternate;
	return e === $ || (t !== null && t === $);
}
function vh(e, t) {
	Ms = xi = !0;
	var a = e.pending;
	a === null ? (t.next = t) : ((t.next = a.next), (a.next = t)),
		(e.pending = t);
}
function jh(e, t, a) {
	if (a & 4194048) {
		var s = t.lanes;
		(s &= e.pendingLanes), (a |= s), (t.lanes = a), im(e, a);
	}
}
var Ql = {
	readContext: qe,
	use: Zi,
	useCallback: ve,
	useContext: ve,
	useEffect: ve,
	useImperativeHandle: ve,
	useLayoutEffect: ve,
	useInsertionEffect: ve,
	useMemo: ve,
	useReducer: ve,
	useRef: ve,
	useState: ve,
	useDebugValue: ve,
	useDeferredValue: ve,
	useTransition: ve,
	useSyncExternalStore: ve,
	useId: ve,
	useHostTransitionStatus: ve,
	useFormState: ve,
	useActionState: ve,
	useOptimistic: ve,
	useMemoCache: ve,
	useCacheRefresh: ve,
};
Ql.useEffectEvent = ve;
var Nh = {
		readContext: qe,
		use: Zi,
		useCallback: (e, t) => (
			(Ge().memoizedState = [e, t === void 0 ? null : t]), e
		),
		useContext: qe,
		useEffect: Sd,
		useImperativeHandle: (e, t, a) => {
			(a = a != null ? a.concat([e]) : null),
				Qn(4194308, 4, oh.bind(null, t, e), a);
		},
		useLayoutEffect: (e, t) => Qn(4194308, 4, e, t),
		useInsertionEffect: (e, t) => {
			Qn(4, 2, e, t);
		},
		useMemo: (e, t) => {
			var a = Ge();
			t = t === void 0 ? null : t;
			var s = e();
			if (ts) {
				va(!0);
				try {
					e();
				} finally {
					va(!1);
				}
			}
			return (a.memoizedState = [s, t]), s;
		},
		useReducer: (e, t, a) => {
			var s = Ge();
			if (a !== void 0) {
				var n = a(t);
				if (ts) {
					va(!0);
					try {
						a(t);
					} finally {
						va(!1);
					}
				}
			} else n = t;
			return (
				(s.memoizedState = s.baseState = n),
				(e = {
					pending: null,
					lanes: 0,
					dispatch: null,
					lastRenderedReducer: e,
					lastRenderedState: n,
				}),
				(s.queue = e),
				(e = e.dispatch = ob.bind(null, $, e)),
				[s.memoizedState, e]
			);
		},
		useRef: (e) => {
			var t = Ge();
			return (e = { current: e }), (t.memoizedState = e);
		},
		useState: (e) => {
			e = Vr(e);
			var t = e.queue,
				a = yh.bind(null, $, t);
			return (t.dispatch = a), [e.memoizedState, a];
		},
		useDebugValue: su,
		useDeferredValue: (e, t) => {
			var a = Ge();
			return lu(a, e, t);
		},
		useTransition: () => {
			var e = Vr(!1);
			return (
				(e = hh.bind(null, $, e.queue, !0, !1)),
				(Ge().memoizedState = e),
				[!1, e]
			);
		},
		useSyncExternalStore: (e, t, a) => {
			var s = $,
				n = Ge();
			if (I) {
				if (a === void 0) throw Error(A(407));
				a = a();
			} else {
				if (((a = t()), oe === null)) throw Error(A(349));
				W & 127 || Jm(s, t, a);
			}
			n.memoizedState = a;
			var i = { value: a, getSnapshot: t };
			return (
				(n.queue = i),
				Sd(Wm.bind(null, s, i, e), [e]),
				(s.flags |= 2048),
				Hs(9, { destroy: void 0 }, Fm.bind(null, s, i, a, t), null),
				a
			);
		},
		useId: () => {
			var e = Ge(),
				t = oe.identifierPrefix;
			if (I) {
				var a = zt,
					s = Mt;
				(a = (s & ~(1 << (32 - it(s) - 1))).toString(32) + a),
					(t = "_" + t + "R_" + a),
					(a = gi++),
					0 < a && (t += "H" + a.toString(32)),
					(t += "_");
			} else (a = ab++), (t = "_" + t + "r_" + a.toString(32) + "_");
			return (e.memoizedState = t);
		},
		useHostTransitionStatus: nu,
		useFormState: vd,
		useActionState: vd,
		useOptimistic: (e) => {
			var t = Ge();
			t.memoizedState = t.baseState = e;
			var a = {
				pending: null,
				lanes: 0,
				dispatch: null,
				lastRenderedReducer: null,
				lastRenderedState: null,
			};
			return (
				(t.queue = a), (t = iu.bind(null, $, !0, a)), (a.dispatch = t), [e, t]
			);
		},
		useMemoCache: eu,
		useCacheRefresh: () => (Ge().memoizedState = rb.bind(null, $)),
		useEffectEvent: (e) => {
			var t = Ge(),
				a = { impl: e };
			return (
				(t.memoizedState = a),
				function () {
					if (ee & 2) throw Error(A(440));
					return a.impl.apply(void 0, arguments);
				}
			);
		},
	},
	cu = {
		readContext: qe,
		use: Zi,
		useCallback: dh,
		useContext: qe,
		useEffect: au,
		useImperativeHandle: uh,
		useInsertionEffect: ch,
		useLayoutEffect: rh,
		useMemo: fh,
		useReducer: Vn,
		useRef: nh,
		useState: () => Vn(la),
		useDebugValue: su,
		useDeferredValue: (e, t) => {
			var a = Se();
			return mh(a, re.memoizedState, e, t);
		},
		useTransition: () => {
			var e = Vn(la)[0],
				t = Se().memoizedState;
			return [typeof e == "boolean" ? e : ln(e), t];
		},
		useSyncExternalStore: Km,
		useId: gh,
		useHostTransitionStatus: nu,
		useFormState: jd,
		useActionState: jd,
		useOptimistic: (e, t) => {
			var a = Se();
			return eh(a, re, e, t);
		},
		useMemoCache: eu,
		useCacheRefresh: bh,
	};
cu.useEffectEvent = ih;
var Sh = {
	readContext: qe,
	use: Zi,
	useCallback: dh,
	useContext: qe,
	useEffect: au,
	useImperativeHandle: uh,
	useInsertionEffect: ch,
	useLayoutEffect: rh,
	useMemo: fh,
	useReducer: Hc,
	useRef: nh,
	useState: () => Hc(la),
	useDebugValue: su,
	useDeferredValue: (e, t) => {
		var a = Se();
		return re === null ? lu(a, e, t) : mh(a, re.memoizedState, e, t);
	},
	useTransition: () => {
		var e = Hc(la)[0],
			t = Se().memoizedState;
		return [typeof e == "boolean" ? e : ln(e), t];
	},
	useSyncExternalStore: Km,
	useId: gh,
	useHostTransitionStatus: nu,
	useFormState: Nd,
	useActionState: Nd,
	useOptimistic: (e, t) => {
		var a = Se();
		return re !== null
			? eh(a, re, e, t)
			: ((a.baseState = e), [e, a.queue.dispatch]);
	},
	useMemoCache: eu,
	useCacheRefresh: bh,
};
Sh.useEffectEvent = ih;
function Yc(e, t, a, s) {
	(t = e.memoizedState),
		(a = a(s, t)),
		(a = a == null ? t : ge({}, t, a)),
		(e.memoizedState = a),
		e.lanes === 0 && (e.updateQueue.baseState = a);
}
var Zr = {
	enqueueSetState: (e, t, a) => {
		e = e._reactInternals;
		var s = ct(),
			n = Ta(s);
		(n.payload = t),
			a != null && (n.callback = a),
			(t = _a(e, n, s)),
			t !== null && (Fe(t, e, s), Tl(t, e, s));
	},
	enqueueReplaceState: (e, t, a) => {
		e = e._reactInternals;
		var s = ct(),
			n = Ta(s);
		(n.tag = 1),
			(n.payload = t),
			a != null && (n.callback = a),
			(t = _a(e, n, s)),
			t !== null && (Fe(t, e, s), Tl(t, e, s));
	},
	enqueueForceUpdate: (e, t) => {
		e = e._reactInternals;
		var a = ct(),
			s = Ta(a);
		(s.tag = 2),
			t != null && (s.callback = t),
			(t = _a(e, s, a)),
			t !== null && (Fe(t, e, a), Tl(t, e, a));
	},
};
function wd(e, t, a, s, n, i, c) {
	return (
		(e = e.stateNode),
		typeof e.shouldComponentUpdate == "function"
			? e.shouldComponentUpdate(s, i, c)
			: t.prototype && t.prototype.isPureReactComponent
				? !ql(a, s) || !ql(n, i)
				: !0
	);
}
function Ed(e, t, a, s) {
	(e = t.state),
		typeof t.componentWillReceiveProps == "function" &&
			t.componentWillReceiveProps(a, s),
		typeof t.UNSAFE_componentWillReceiveProps == "function" &&
			t.UNSAFE_componentWillReceiveProps(a, s),
		t.state !== e && Zr.enqueueReplaceState(t, t.state, null);
}
function as(e, t) {
	var a = t;
	if ("ref" in t) {
		a = {};
		for (var s in t) s !== "ref" && (a[s] = t[s]);
	}
	if ((e = e.defaultProps)) {
		a === t && (a = ge({}, a));
		for (var n in e) a[n] === void 0 && (a[n] = e[n]);
	}
	return a;
}
function wh(e) {
	oi(e);
}
function Eh(e) {
	console.error(e);
}
function Ch(e) {
	oi(e);
}
function bi(e, t) {
	try {
		var a = e.onUncaughtError;
		a(t.value, { componentStack: t.stack });
	} catch (s) {
		setTimeout(() => {
			throw s;
		});
	}
}
function Cd(e, t, a) {
	try {
		var s = e.onCaughtError;
		s(a.value, {
			componentStack: a.stack,
			errorBoundary: t.tag === 1 ? t.stateNode : null,
		});
	} catch (n) {
		setTimeout(() => {
			throw n;
		});
	}
}
function $r(e, t, a) {
	return (
		(a = Ta(a)),
		(a.tag = 3),
		(a.payload = { element: null }),
		(a.callback = () => {
			bi(e, t);
		}),
		a
	);
}
function Th(e) {
	return (e = Ta(e)), (e.tag = 3), e;
}
function _h(e, t, a, s) {
	var n = a.type.getDerivedStateFromError;
	if (typeof n == "function") {
		var i = s.value;
		(e.payload = () => n(i)),
			(e.callback = () => {
				Cd(t, a, s);
			});
	}
	var c = a.stateNode;
	c !== null &&
		typeof c.componentDidCatch == "function" &&
		(e.callback = function () {
			Cd(t, a, s),
				typeof n != "function" &&
					(Aa === null ? (Aa = new Set([this])) : Aa.add(this));
			var r = s.stack;
			this.componentDidCatch(s.value, { componentStack: r !== null ? r : "" });
		});
}
function ub(e, t, a, s, n) {
	if (
		((a.flags |= 32768),
		s !== null && typeof s == "object" && typeof s.then == "function")
	) {
		if (
			((t = a.alternate),
			t !== null && Js(t, a, n, !0),
			(a = ot.current),
			a !== null)
		) {
			switch (a.tag) {
				case 31:
				case 13:
					return (
						Nt === null ? Si() : a.alternate === null && je === 0 && (je = 3),
						(a.flags &= -257),
						(a.flags |= 65536),
						(a.lanes = n),
						s === mi
							? (a.flags |= 16384)
							: ((t = a.updateQueue),
								t === null ? (a.updateQueue = new Set([s])) : t.add(s),
								Pc(e, s, n)),
						!1
					);
				case 22:
					return (
						(a.flags |= 65536),
						s === mi
							? (a.flags |= 16384)
							: ((t = a.updateQueue),
								t === null
									? ((t = {
											transitions: null,
											markerInstances: null,
											retryQueue: new Set([s]),
										}),
										(a.updateQueue = t))
									: ((a = t.retryQueue),
										a === null ? (t.retryQueue = new Set([s])) : a.add(s)),
								Pc(e, s, n)),
						!1
					);
			}
			throw Error(A(435, a.tag));
		}
		return Pc(e, s, n), Si(), !1;
	}
	if (I)
		return (
			(t = ot.current),
			t !== null
				? (!(t.flags & 65536) && (t.flags |= 256),
					(t.flags |= 65536),
					(t.lanes = n),
					s !== zr && ((e = Error(A(422), { cause: s })), Yl(vt(e, a))))
				: (s !== zr && ((t = Error(A(423), { cause: s })), Yl(vt(t, a))),
					(e = e.current.alternate),
					(e.flags |= 65536),
					(n &= -n),
					(e.lanes |= n),
					(s = vt(s, a)),
					(n = $r(e.stateNode, s, n)),
					qc(e, n),
					je !== 4 && (je = 2)),
			!1
		);
	var i = Error(A(520), { cause: s });
	if (
		((i = vt(i, a)),
		Ml === null ? (Ml = [i]) : Ml.push(i),
		je !== 4 && (je = 2),
		t === null)
	)
		return !0;
	(s = vt(s, a)), (a = t);
	do {
		switch (a.tag) {
			case 3:
				return (
					(a.flags |= 65536),
					(e = n & -n),
					(a.lanes |= e),
					(e = $r(a.stateNode, s, e)),
					qc(a, e),
					!1
				);
			case 1:
				if (
					((t = a.type),
					(i = a.stateNode),
					(a.flags & 128) === 0 &&
						(typeof t.getDerivedStateFromError == "function" ||
							(i !== null &&
								typeof i.componentDidCatch == "function" &&
								(Aa === null || !Aa.has(i)))))
				)
					return (
						(a.flags |= 65536),
						(n &= -n),
						(a.lanes |= n),
						(n = Th(n)),
						_h(n, e, a, s),
						qc(a, n),
						!1
					);
		}
		a = a.return;
	} while (a !== null);
	return !1;
}
var ru = Error(A(461)),
	_e = !1;
function Le(e, t, a, s) {
	t.child = e === null ? Gm(t, null, a, s) : es(t, e.child, a, s);
}
function Td(e, t, a, s, n) {
	a = a.render;
	var i = t.ref;
	if ("ref" in s) {
		var c = {};
		for (var r in s) r !== "ref" && (c[r] = s[r]);
	} else c = s;
	return (
		Ia(t),
		(s = Fo(e, t, a, c, i, n)),
		(r = Wo()),
		e !== null && !_e
			? (Po(e, t, n), na(e, t, n))
			: (I && r && Go(t), (t.flags |= 1), Le(e, t, s, n), t.child)
	);
}
function _d(e, t, a, s, n) {
	if (e === null) {
		var i = a.type;
		return typeof i == "function" &&
			!Yo(i) &&
			i.defaultProps === void 0 &&
			a.compare === null
			? ((t.tag = 15), (t.type = i), Ah(e, t, i, s, n))
			: ((e = Yn(a.type, null, s, t, t.mode, n)),
				(e.ref = t.ref),
				(e.return = t),
				(t.child = e));
	}
	if (((i = e.child), !ou(e, n))) {
		var c = i.memoizedProps;
		if (
			((a = a.compare), (a = a !== null ? a : ql), a(c, s) && e.ref === t.ref)
		)
			return na(e, t, n);
	}
	return (
		(t.flags |= 1),
		(e = It(i, s)),
		(e.ref = t.ref),
		(e.return = t),
		(t.child = e)
	);
}
function Ah(e, t, a, s, n) {
	if (e !== null) {
		var i = e.memoizedProps;
		if (ql(i, s) && e.ref === t.ref)
			if (((_e = !1), (t.pendingProps = s = i), ou(e, n)))
				e.flags & 131072 && (_e = !0);
			else return (t.lanes = e.lanes), na(e, t, n);
	}
	return Kr(e, t, a, s, n);
}
function Rh(e, t, a, s) {
	var n = s.children,
		i = e !== null ? e.memoizedState : null;
	if (
		(e === null &&
			t.stateNode === null &&
			(t.stateNode = {
				_visibility: 1,
				_pendingMarkers: null,
				_retryCache: null,
				_transitions: null,
			}),
		s.mode === "hidden")
	) {
		if (t.flags & 128) {
			if (((i = i !== null ? i.baseLanes | a : a), e !== null)) {
				for (s = t.child = e.child, n = 0; s !== null; )
					(n = n | s.lanes | s.childLanes), (s = s.sibling);
				s = n & ~i;
			} else (s = 0), (t.child = null);
			return Ad(e, t, i, a, s);
		}
		if (a & 536870912)
			(t.memoizedState = { baseLanes: 0, cachePool: null }),
				e !== null && Gn(t, i !== null ? i.cachePool : null),
				i !== null ? gd(t, i) : Yr(),
				Xm(t);
		else
			return (
				(s = t.lanes = 536870912),
				Ad(e, t, i !== null ? i.baseLanes | a : a, a, s)
			);
	} else
		i !== null
			? (Gn(t, i.cachePool), gd(t, i), ba(), (t.memoizedState = null))
			: (e !== null && Gn(t, null), Yr(), ba());
	return Le(e, t, n, a), t.child;
}
function yl(e, t) {
	return (
		(e !== null && e.tag === 22) ||
			t.stateNode !== null ||
			(t.stateNode = {
				_visibility: 1,
				_pendingMarkers: null,
				_retryCache: null,
				_transitions: null,
			}),
		t.sibling
	);
}
function Ad(e, t, a, s, n) {
	var i = Xo();
	return (
		(i = i === null ? null : { parent: Te._currentValue, pool: i }),
		(t.memoizedState = { baseLanes: a, cachePool: i }),
		e !== null && Gn(t, null),
		Yr(),
		Xm(t),
		e !== null && Js(e, t, s, !0),
		(t.childLanes = n),
		null
	);
}
function Xn(e, t) {
	return (
		(t = yi({ mode: t.mode, children: t.children }, e.mode)),
		(t.ref = e.ref),
		(e.child = t),
		(t.return = e),
		t
	);
}
function Rd(e, t, a) {
	return (
		es(t, e.child, null, a),
		(e = Xn(t, t.pendingProps)),
		(e.flags |= 2),
		tt(t),
		(t.memoizedState = null),
		e
	);
}
function db(e, t, a) {
	var s = t.pendingProps,
		n = (t.flags & 128) !== 0;
	if (((t.flags &= -129), e === null)) {
		if (I) {
			if (s.mode === "hidden")
				return (e = Xn(t, s)), (t.lanes = 536870912), yl(null, e);
			if (
				(Gr(t),
				(e = pe)
					? ((e = Np(e, jt)),
						(e = e !== null && e.data === "&" ? e : null),
						e !== null &&
							((t.memoizedState = {
								dehydrated: e,
								treeContext: Ua !== null ? { id: Mt, overflow: zt } : null,
								retryLane: 536870912,
								hydrationErrors: null,
							}),
							(a = Um(e)),
							(a.return = t),
							(t.child = a),
							(Be = t),
							(pe = null)))
					: (e = null),
				e === null)
			)
				throw La(t);
			return (t.lanes = 536870912), null;
		}
		return Xn(t, s);
	}
	var i = e.memoizedState;
	if (i !== null) {
		var c = i.dehydrated;
		if ((Gr(t), n))
			if (t.flags & 256) (t.flags &= -257), (t = Rd(e, t, a));
			else if (t.memoizedState !== null)
				(t.child = e.child), (t.flags |= 128), (t = null);
			else throw Error(A(558));
		else if ((_e || Js(e, t, a, !1), (n = (a & e.childLanes) !== 0), _e || n)) {
			if (
				((s = oe), s !== null && ((c = cm(s, a)), c !== 0 && c !== i.retryLane))
			)
				throw ((i.retryLane = c), is(e, c), Fe(s, e, c), ru);
			Si(), (t = Rd(e, t, a));
		} else
			(e = i.treeContext),
				(pe = St(c.nextSibling)),
				(Be = t),
				(I = !0),
				(Ca = null),
				(jt = !1),
				e !== null && km(t, e),
				(t = Xn(t, s)),
				(t.flags |= 4096);
		return t;
	}
	return (
		(e = It(e.child, { mode: s.mode, children: s.children })),
		(e.ref = t.ref),
		(t.child = e),
		(e.return = t),
		e
	);
}
function Zn(e, t) {
	var a = t.ref;
	if (a === null) e !== null && e.ref !== null && (t.flags |= 4194816);
	else {
		if (typeof a != "function" && typeof a != "object") throw Error(A(284));
		(e === null || e.ref !== a) && (t.flags |= 4194816);
	}
}
function Kr(e, t, a, s, n) {
	return (
		Ia(t),
		(a = Fo(e, t, a, s, void 0, n)),
		(s = Wo()),
		e !== null && !_e
			? (Po(e, t, n), na(e, t, n))
			: (I && s && Go(t), (t.flags |= 1), Le(e, t, a, n), t.child)
	);
}
function Od(e, t, a, s, n, i) {
	return (
		Ia(t),
		(t.updateQueue = null),
		(a = $m(t, s, a, n)),
		Zm(e),
		(s = Wo()),
		e !== null && !_e
			? (Po(e, t, i), na(e, t, i))
			: (I && s && Go(t), (t.flags |= 1), Le(e, t, a, i), t.child)
	);
}
function Dd(e, t, a, s, n) {
	if ((Ia(t), t.stateNode === null)) {
		var i = ws,
			c = a.contextType;
		typeof c == "object" && c !== null && (i = qe(c)),
			(i = new a(s, i)),
			(t.memoizedState =
				i.state !== null && i.state !== void 0 ? i.state : null),
			(i.updater = Zr),
			(t.stateNode = i),
			(i._reactInternals = t),
			(i = t.stateNode),
			(i.props = s),
			(i.state = t.memoizedState),
			(i.refs = {}),
			$o(t),
			(c = a.contextType),
			(i.context = typeof c == "object" && c !== null ? qe(c) : ws),
			(i.state = t.memoizedState),
			(c = a.getDerivedStateFromProps),
			typeof c == "function" && (Yc(t, a, c, s), (i.state = t.memoizedState)),
			typeof a.getDerivedStateFromProps == "function" ||
				typeof i.getSnapshotBeforeUpdate == "function" ||
				(typeof i.UNSAFE_componentWillMount != "function" &&
					typeof i.componentWillMount != "function") ||
				((c = i.state),
				typeof i.componentWillMount == "function" && i.componentWillMount(),
				typeof i.UNSAFE_componentWillMount == "function" &&
					i.UNSAFE_componentWillMount(),
				c !== i.state && Zr.enqueueReplaceState(i, i.state, null),
				Al(t, s, i, n),
				_l(),
				(i.state = t.memoizedState)),
			typeof i.componentDidMount == "function" && (t.flags |= 4194308),
			(s = !0);
	} else if (e === null) {
		i = t.stateNode;
		var r = t.memoizedProps,
			o = as(a, r);
		i.props = o;
		var u = i.context,
			h = a.contextType;
		(c = ws), typeof h == "object" && h !== null && (c = qe(h));
		var m = a.getDerivedStateFromProps;
		(h =
			typeof m == "function" || typeof i.getSnapshotBeforeUpdate == "function"),
			(r = t.pendingProps !== r),
			h ||
				(typeof i.UNSAFE_componentWillReceiveProps != "function" &&
					typeof i.componentWillReceiveProps != "function") ||
				((r || u !== c) && Ed(t, i, s, c)),
			(pa = !1);
		var x = t.memoizedState;
		(i.state = x),
			Al(t, s, i, n),
			_l(),
			(u = t.memoizedState),
			r || x !== u || pa
				? (typeof m == "function" && (Yc(t, a, m, s), (u = t.memoizedState)),
					(o = pa || wd(t, a, o, s, x, u, c))
						? (h ||
								(typeof i.UNSAFE_componentWillMount != "function" &&
									typeof i.componentWillMount != "function") ||
								(typeof i.componentWillMount == "function" &&
									i.componentWillMount(),
								typeof i.UNSAFE_componentWillMount == "function" &&
									i.UNSAFE_componentWillMount()),
							typeof i.componentDidMount == "function" && (t.flags |= 4194308))
						: (typeof i.componentDidMount == "function" && (t.flags |= 4194308),
							(t.memoizedProps = s),
							(t.memoizedState = u)),
					(i.props = s),
					(i.state = u),
					(i.context = c),
					(s = o))
				: (typeof i.componentDidMount == "function" && (t.flags |= 4194308),
					(s = !1));
	} else {
		(i = t.stateNode),
			qr(e, t),
			(c = t.memoizedProps),
			(h = as(a, c)),
			(i.props = h),
			(m = t.pendingProps),
			(x = i.context),
			(u = a.contextType),
			(o = ws),
			typeof u == "object" && u !== null && (o = qe(u)),
			(r = a.getDerivedStateFromProps),
			(u =
				typeof r == "function" ||
				typeof i.getSnapshotBeforeUpdate == "function") ||
				(typeof i.UNSAFE_componentWillReceiveProps != "function" &&
					typeof i.componentWillReceiveProps != "function") ||
				((c !== m || x !== o) && Ed(t, i, s, o)),
			(pa = !1),
			(x = t.memoizedState),
			(i.state = x),
			Al(t, s, i, n),
			_l();
		var g = t.memoizedState;
		c !== m ||
		x !== g ||
		pa ||
		(e !== null && e.dependencies !== null && fi(e.dependencies))
			? (typeof r == "function" && (Yc(t, a, r, s), (g = t.memoizedState)),
				(h =
					pa ||
					wd(t, a, h, s, x, g, o) ||
					(e !== null && e.dependencies !== null && fi(e.dependencies)))
					? (u ||
							(typeof i.UNSAFE_componentWillUpdate != "function" &&
								typeof i.componentWillUpdate != "function") ||
							(typeof i.componentWillUpdate == "function" &&
								i.componentWillUpdate(s, g, o),
							typeof i.UNSAFE_componentWillUpdate == "function" &&
								i.UNSAFE_componentWillUpdate(s, g, o)),
						typeof i.componentDidUpdate == "function" && (t.flags |= 4),
						typeof i.getSnapshotBeforeUpdate == "function" && (t.flags |= 1024))
					: (typeof i.componentDidUpdate != "function" ||
							(c === e.memoizedProps && x === e.memoizedState) ||
							(t.flags |= 4),
						typeof i.getSnapshotBeforeUpdate != "function" ||
							(c === e.memoizedProps && x === e.memoizedState) ||
							(t.flags |= 1024),
						(t.memoizedProps = s),
						(t.memoizedState = g)),
				(i.props = s),
				(i.state = g),
				(i.context = o),
				(s = h))
			: (typeof i.componentDidUpdate != "function" ||
					(c === e.memoizedProps && x === e.memoizedState) ||
					(t.flags |= 4),
				typeof i.getSnapshotBeforeUpdate != "function" ||
					(c === e.memoizedProps && x === e.memoizedState) ||
					(t.flags |= 1024),
				(s = !1));
	}
	return (
		(i = s),
		Zn(e, t),
		(s = (t.flags & 128) !== 0),
		i || s
			? ((i = t.stateNode),
				(a =
					s && typeof a.getDerivedStateFromError != "function"
						? null
						: i.render()),
				(t.flags |= 1),
				e !== null && s
					? ((t.child = es(t, e.child, null, n)), (t.child = es(t, null, a, n)))
					: Le(e, t, a, n),
				(t.memoizedState = i.state),
				(e = t.child))
			: (e = na(e, t, n)),
		e
	);
}
function Md(e, t, a, s) {
	return Pa(), (t.flags |= 256), Le(e, t, a, s), t.child;
}
var Gc = {
	dehydrated: null,
	treeContext: null,
	retryLane: 0,
	hydrationErrors: null,
};
function Vc(e) {
	return { baseLanes: e, cachePool: qm() };
}
function Qc(e, t, a) {
	return (e = e !== null ? e.childLanes & ~a : 0), t && (e |= st), e;
}
function Oh(e, t, a) {
	var s = t.pendingProps,
		n = !1,
		i = (t.flags & 128) !== 0,
		c;
	if (
		((c = i) ||
			(c =
				e !== null && e.memoizedState === null ? !1 : (Ne.current & 2) !== 0),
		c && ((n = !0), (t.flags &= -129)),
		(c = (t.flags & 32) !== 0),
		(t.flags &= -33),
		e === null)
	) {
		if (I) {
			if (
				(n ? ga(t) : ba(),
				(e = pe)
					? ((e = Np(e, jt)),
						(e = e !== null && e.data !== "&" ? e : null),
						e !== null &&
							((t.memoizedState = {
								dehydrated: e,
								treeContext: Ua !== null ? { id: Mt, overflow: zt } : null,
								retryLane: 536870912,
								hydrationErrors: null,
							}),
							(a = Um(e)),
							(a.return = t),
							(t.child = a),
							(Be = t),
							(pe = null)))
					: (e = null),
				e === null)
			)
				throw La(t);
			return ro(e) ? (t.lanes = 32) : (t.lanes = 536870912), null;
		}
		var r = s.children;
		return (
			(s = s.fallback),
			n
				? (ba(),
					(n = t.mode),
					(r = yi({ mode: "hidden", children: r }, n)),
					(s = Ka(s, n, a, null)),
					(r.return = t),
					(s.return = t),
					(r.sibling = s),
					(t.child = r),
					(s = t.child),
					(s.memoizedState = Vc(a)),
					(s.childLanes = Qc(e, c, a)),
					(t.memoizedState = Gc),
					yl(null, s))
				: (ga(t), Jr(t, r))
		);
	}
	var o = e.memoizedState;
	if (o !== null && ((r = o.dehydrated), r !== null)) {
		if (i)
			t.flags & 256
				? (ga(t), (t.flags &= -257), (t = Xc(e, t, a)))
				: t.memoizedState !== null
					? (ba(), (t.child = e.child), (t.flags |= 128), (t = null))
					: (ba(),
						(r = s.fallback),
						(n = t.mode),
						(s = yi({ mode: "visible", children: s.children }, n)),
						(r = Ka(r, n, a, null)),
						(r.flags |= 2),
						(s.return = t),
						(r.return = t),
						(s.sibling = r),
						(t.child = s),
						es(t, e.child, null, a),
						(s = t.child),
						(s.memoizedState = Vc(a)),
						(s.childLanes = Qc(e, c, a)),
						(t.memoizedState = Gc),
						(t = yl(null, s)));
		else if ((ga(t), ro(r))) {
			if (((c = r.nextSibling && r.nextSibling.dataset), c)) var u = c.dgst;
			(c = u),
				(s = Error(A(419))),
				(s.stack = ""),
				(s.digest = c),
				Yl({ value: s, source: null, stack: null }),
				(t = Xc(e, t, a));
		} else if (
			(_e || Js(e, t, a, !1), (c = (a & e.childLanes) !== 0), _e || c)
		) {
			if (
				((c = oe), c !== null && ((s = cm(c, a)), s !== 0 && s !== o.retryLane))
			)
				throw ((o.retryLane = s), is(e, s), Fe(c, e, s), ru);
			co(r) || Si(), (t = Xc(e, t, a));
		} else
			co(r)
				? ((t.flags |= 192), (t.child = e.child), (t = null))
				: ((e = o.treeContext),
					(pe = St(r.nextSibling)),
					(Be = t),
					(I = !0),
					(Ca = null),
					(jt = !1),
					e !== null && km(t, e),
					(t = Jr(t, s.children)),
					(t.flags |= 4096));
		return t;
	}
	return n
		? (ba(),
			(r = s.fallback),
			(n = t.mode),
			(o = e.child),
			(u = o.sibling),
			(s = It(o, { mode: "hidden", children: s.children })),
			(s.subtreeFlags = o.subtreeFlags & 65011712),
			u !== null ? (r = It(u, r)) : ((r = Ka(r, n, a, null)), (r.flags |= 2)),
			(r.return = t),
			(s.return = t),
			(s.sibling = r),
			(t.child = s),
			yl(null, s),
			(s = t.child),
			(r = e.child.memoizedState),
			r === null
				? (r = Vc(a))
				: ((n = r.cachePool),
					n !== null
						? ((o = Te._currentValue),
							(n = n.parent !== o ? { parent: o, pool: o } : n))
						: (n = qm()),
					(r = { baseLanes: r.baseLanes | a, cachePool: n })),
			(s.memoizedState = r),
			(s.childLanes = Qc(e, c, a)),
			(t.memoizedState = Gc),
			yl(e.child, s))
		: (ga(t),
			(a = e.child),
			(e = a.sibling),
			(a = It(a, { mode: "visible", children: s.children })),
			(a.return = t),
			(a.sibling = null),
			e !== null &&
				((c = t.deletions),
				c === null ? ((t.deletions = [e]), (t.flags |= 16)) : c.push(e)),
			(t.child = a),
			(t.memoizedState = null),
			a);
}
function Jr(e, t) {
	return (
		(t = yi({ mode: "visible", children: t }, e.mode)),
		(t.return = e),
		(e.child = t)
	);
}
function yi(e, t) {
	return (e = at(22, e, null, t)), (e.lanes = 0), e;
}
function Xc(e, t, a) {
	return (
		es(t, e.child, null, a),
		(e = Jr(t, t.pendingProps.children)),
		(e.flags |= 2),
		(t.memoizedState = null),
		e
	);
}
function zd(e, t, a) {
	e.lanes |= t;
	var s = e.alternate;
	s !== null && (s.lanes |= t), Lr(e.return, t, a);
}
function Zc(e, t, a, s, n, i) {
	var c = e.memoizedState;
	c === null
		? (e.memoizedState = {
				isBackwards: t,
				rendering: null,
				renderingStartTime: 0,
				last: s,
				tail: a,
				tailMode: n,
				treeForkCount: i,
			})
		: ((c.isBackwards = t),
			(c.rendering = null),
			(c.renderingStartTime = 0),
			(c.last = s),
			(c.tail = a),
			(c.tailMode = n),
			(c.treeForkCount = i));
}
function Dh(e, t, a) {
	var s = t.pendingProps,
		n = s.revealOrder,
		i = s.tail;
	s = s.children;
	var c = Ne.current,
		r = (c & 2) !== 0;
	if (
		(r ? ((c = (c & 1) | 2), (t.flags |= 128)) : (c &= 1),
		de(Ne, c),
		Le(e, t, s, a),
		(s = I ? Hl : 0),
		!r && e !== null && e.flags & 128)
	)
		e: for (e = t.child; e !== null; ) {
			if (e.tag === 13) e.memoizedState !== null && zd(e, a, t);
			else if (e.tag === 19) zd(e, a, t);
			else if (e.child !== null) {
				(e.child.return = e), (e = e.child);
				continue;
			}
			if (e === t) break;
			for (; e.sibling === null; ) {
				if (e.return === null || e.return === t) break e;
				e = e.return;
			}
			(e.sibling.return = e.return), (e = e.sibling);
		}
	switch (n) {
		case "forwards":
			for (a = t.child, n = null; a !== null; )
				(e = a.alternate),
					e !== null && pi(e) === null && (n = a),
					(a = a.sibling);
			(a = n),
				a === null
					? ((n = t.child), (t.child = null))
					: ((n = a.sibling), (a.sibling = null)),
				Zc(t, !1, n, a, i, s);
			break;
		case "backwards":
		case "unstable_legacy-backwards":
			for (a = null, n = t.child, t.child = null; n !== null; ) {
				if (((e = n.alternate), e !== null && pi(e) === null)) {
					t.child = n;
					break;
				}
				(e = n.sibling), (n.sibling = a), (a = n), (n = e);
			}
			Zc(t, !0, a, null, i, s);
			break;
		case "together":
			Zc(t, !1, null, null, void 0, s);
			break;
		default:
			t.memoizedState = null;
	}
	return t.child;
}
function na(e, t, a) {
	if (
		(e !== null && (t.dependencies = e.dependencies),
		(Ba |= t.lanes),
		!(a & t.childLanes))
	)
		if (e !== null) {
			if ((Js(e, t, a, !1), (a & t.childLanes) === 0)) return null;
		} else return null;
	if (e !== null && t.child !== e.child) throw Error(A(153));
	if (t.child !== null) {
		for (
			e = t.child, a = It(e, e.pendingProps), t.child = a, a.return = t;
			e.sibling !== null;
		)
			(e = e.sibling), (a = a.sibling = It(e, e.pendingProps)), (a.return = t);
		a.sibling = null;
	}
	return t.child;
}
function ou(e, t) {
	return e.lanes & t ? !0 : ((e = e.dependencies), !!(e !== null && fi(e)));
}
function fb(e, t, a) {
	switch (t.tag) {
		case 3:
			ni(t, t.stateNode.containerInfo), xa(t, Te, e.memoizedState.cache), Pa();
			break;
		case 27:
		case 5:
			Sr(t);
			break;
		case 4:
			ni(t, t.stateNode.containerInfo);
			break;
		case 10:
			xa(t, t.type, t.memoizedProps.value);
			break;
		case 31:
			if (t.memoizedState !== null) return (t.flags |= 128), Gr(t), null;
			break;
		case 13: {
			var s = t.memoizedState;
			if (s !== null)
				return s.dehydrated !== null
					? (ga(t), (t.flags |= 128), null)
					: a & t.child.childLanes
						? Oh(e, t, a)
						: (ga(t), (e = na(e, t, a)), e !== null ? e.sibling : null);
			ga(t);
			break;
		}
		case 19: {
			var n = (e.flags & 128) !== 0;
			if (
				((s = (a & t.childLanes) !== 0),
				s || (Js(e, t, a, !1), (s = (a & t.childLanes) !== 0)),
				n)
			) {
				if (s) return Dh(e, t, a);
				t.flags |= 128;
			}
			if (
				((n = t.memoizedState),
				n !== null &&
					((n.rendering = null), (n.tail = null), (n.lastEffect = null)),
				de(Ne, Ne.current),
				s)
			)
				break;
			return null;
		}
		case 22:
			return (t.lanes = 0), Rh(e, t, a, t.pendingProps);
		case 24:
			xa(t, Te, e.memoizedState.cache);
	}
	return na(e, t, a);
}
function Mh(e, t, a) {
	if (e !== null)
		if (e.memoizedProps !== t.pendingProps) _e = !0;
		else {
			if (!ou(e, a) && !(t.flags & 128)) return (_e = !1), fb(e, t, a);
			_e = !!(e.flags & 131072);
		}
	else (_e = !1), I && t.flags & 1048576 && Lm(t, Hl, t.index);
	switch (((t.lanes = 0), t.tag)) {
		case 16:
			e: {
				var s = t.pendingProps;
				if (((e = Xa(t.elementType)), (t.type = e), typeof e == "function"))
					Yo(e)
						? ((s = as(e, s)), (t.tag = 1), (t = Dd(null, t, e, s, a)))
						: ((t.tag = 0), (t = Kr(null, t, e, s, a)));
				else {
					if (e != null) {
						var n = e.$$typeof;
						if (n === To) {
							(t.tag = 11), (t = Td(null, t, e, s, a));
							break e;
						} else if (n === _o) {
							(t.tag = 14), (t = _d(null, t, e, s, a));
							break e;
						}
					}
					throw ((t = jr(e) || e), Error(A(306, t, "")));
				}
			}
			return t;
		case 0:
			return Kr(e, t, t.type, t.pendingProps, a);
		case 1:
			return (s = t.type), (n = as(s, t.pendingProps)), Dd(e, t, s, n, a);
		case 3:
			e: {
				if ((ni(t, t.stateNode.containerInfo), e === null)) throw Error(A(387));
				s = t.pendingProps;
				var i = t.memoizedState;
				(n = i.element), qr(e, t), Al(t, s, null, a);
				var c = t.memoizedState;
				if (
					((s = c.cache),
					xa(t, Te, s),
					s !== i.cache && kr(t, [Te], a, !0),
					_l(),
					(s = c.element),
					i.isDehydrated)
				)
					if (
						((i = { element: s, isDehydrated: !1, cache: c.cache }),
						(t.updateQueue.baseState = i),
						(t.memoizedState = i),
						t.flags & 256)
					) {
						t = Md(e, t, s, a);
						break e;
					} else if (s !== n) {
						(n = vt(Error(A(424)), t)), Yl(n), (t = Md(e, t, s, a));
						break e;
					} else {
						switch (((e = t.stateNode.containerInfo), e.nodeType)) {
							case 9:
								e = e.body;
								break;
							default:
								e = e.nodeName === "HTML" ? e.ownerDocument.body : e;
						}
						for (
							pe = St(e.firstChild),
								Be = t,
								I = !0,
								Ca = null,
								jt = !0,
								a = Gm(t, null, s, a),
								t.child = a;
							a;
						)
							(a.flags = (a.flags & -3) | 4096), (a = a.sibling);
					}
				else {
					if ((Pa(), s === n)) {
						t = na(e, t, a);
						break e;
					}
					Le(e, t, s, a);
				}
				t = t.child;
			}
			return t;
		case 26:
			return (
				Zn(e, t),
				e === null
					? (a = ef(t.type, null, t.pendingProps, null))
						? (t.memoizedState = a)
						: I ||
							((a = t.type),
							(e = t.pendingProps),
							(s = Ti(Ea.current).createElement(a)),
							(s[ke] = t),
							(s[We] = e),
							He(s, a, e),
							Me(s),
							(t.stateNode = s))
					: (t.memoizedState = ef(
							t.type,
							e.memoizedProps,
							t.pendingProps,
							e.memoizedState,
						)),
				null
			);
		case 27:
			return (
				Sr(t),
				e === null &&
					I &&
					((s = t.stateNode = Sp(t.type, t.pendingProps, Ea.current)),
					(Be = t),
					(jt = !0),
					(n = pe),
					Ha(t.type) ? ((oo = n), (pe = St(s.firstChild))) : (pe = n)),
				Le(e, t, t.pendingProps.children, a),
				Zn(e, t),
				e === null && (t.flags |= 4194304),
				t.child
			);
		case 5:
			return (
				e === null &&
					I &&
					((n = s = pe) &&
						((s = Gb(s, t.type, t.pendingProps, jt)),
						s !== null
							? ((t.stateNode = s),
								(Be = t),
								(pe = St(s.firstChild)),
								(jt = !1),
								(n = !0))
							: (n = !1)),
					n || La(t)),
				Sr(t),
				(n = t.type),
				(i = t.pendingProps),
				(c = e !== null ? e.memoizedProps : null),
				(s = i.children),
				no(n, i) ? (s = null) : c !== null && no(n, c) && (t.flags |= 32),
				t.memoizedState !== null &&
					((n = Fo(e, t, sb, null, null, a)), ($l._currentValue = n)),
				Zn(e, t),
				Le(e, t, s, a),
				t.child
			);
		case 6:
			return (
				e === null &&
					I &&
					((e = a = pe) &&
						((a = Vb(a, t.pendingProps, jt)),
						a !== null
							? ((t.stateNode = a), (Be = t), (pe = null), (e = !0))
							: (e = !1)),
					e || La(t)),
				null
			);
		case 13:
			return Oh(e, t, a);
		case 4:
			return (
				ni(t, t.stateNode.containerInfo),
				(s = t.pendingProps),
				e === null ? (t.child = es(t, null, s, a)) : Le(e, t, s, a),
				t.child
			);
		case 11:
			return Td(e, t, t.type, t.pendingProps, a);
		case 7:
			return Le(e, t, t.pendingProps, a), t.child;
		case 8:
			return Le(e, t, t.pendingProps.children, a), t.child;
		case 12:
			return Le(e, t, t.pendingProps.children, a), t.child;
		case 10:
			return (
				(s = t.pendingProps),
				xa(t, t.type, s.value),
				Le(e, t, s.children, a),
				t.child
			);
		case 9:
			return (
				(n = t.type._context),
				(s = t.pendingProps.children),
				Ia(t),
				(n = qe(n)),
				(s = s(n)),
				(t.flags |= 1),
				Le(e, t, s, a),
				t.child
			);
		case 14:
			return _d(e, t, t.type, t.pendingProps, a);
		case 15:
			return Ah(e, t, t.type, t.pendingProps, a);
		case 19:
			return Dh(e, t, a);
		case 31:
			return db(e, t, a);
		case 22:
			return Rh(e, t, a, t.pendingProps);
		case 24:
			return (
				Ia(t),
				(s = qe(Te)),
				e === null
					? ((n = Xo()),
						n === null &&
							((n = oe),
							(i = Qo()),
							(n.pooledCache = i),
							i.refCount++,
							i !== null && (n.pooledCacheLanes |= a),
							(n = i)),
						(t.memoizedState = { parent: s, cache: n }),
						$o(t),
						xa(t, Te, n))
					: (e.lanes & a && (qr(e, t), Al(t, null, null, a), _l()),
						(n = e.memoizedState),
						(i = t.memoizedState),
						n.parent !== s
							? ((n = { parent: s, cache: s }),
								(t.memoizedState = n),
								t.lanes === 0 &&
									(t.memoizedState = t.updateQueue.baseState = n),
								xa(t, Te, s))
							: ((s = i.cache),
								xa(t, Te, s),
								s !== n.cache && kr(t, [Te], a, !0))),
				Le(e, t, t.pendingProps.children, a),
				t.child
			);
		case 29:
			throw t.pendingProps;
	}
	throw Error(A(156, t.tag));
}
function Qt(e) {
	e.flags |= 4;
}
function $c(e, t, a, s, n) {
	if (((t = (e.mode & 32) !== 0) && (t = !1), t)) {
		if (((e.flags |= 16777216), (n & 335544128) === n))
			if (e.stateNode.complete) e.flags |= 8192;
			else if (sp()) e.flags |= 8192;
			else throw ((Fa = mi), Zo);
	} else e.flags &= -16777217;
}
function Ud(e, t) {
	if (t.type !== "stylesheet" || t.state.loading & 4) e.flags &= -16777217;
	else if (((e.flags |= 16777216), !Cp(t)))
		if (sp()) e.flags |= 8192;
		else throw ((Fa = mi), Zo);
}
function Cn(e, t) {
	t !== null && (e.flags |= 4),
		e.flags & 16384 &&
			((t = e.tag !== 22 ? lm() : 536870912), (e.lanes |= t), (Ys |= t));
}
function dl(e, t) {
	if (!I)
		switch (e.tailMode) {
			case "hidden":
				t = e.tail;
				for (var a = null; t !== null; )
					t.alternate !== null && (a = t), (t = t.sibling);
				a === null ? (e.tail = null) : (a.sibling = null);
				break;
			case "collapsed":
				a = e.tail;
				for (var s = null; a !== null; )
					a.alternate !== null && (s = a), (a = a.sibling);
				s === null
					? t || e.tail === null
						? (e.tail = null)
						: (e.tail.sibling = null)
					: (s.sibling = null);
		}
}
function he(e) {
	var t = e.alternate !== null && e.alternate.child === e.child,
		a = 0,
		s = 0;
	if (t)
		for (var n = e.child; n !== null; )
			(a |= n.lanes | n.childLanes),
				(s |= n.subtreeFlags & 65011712),
				(s |= n.flags & 65011712),
				(n.return = e),
				(n = n.sibling);
	else
		for (n = e.child; n !== null; )
			(a |= n.lanes | n.childLanes),
				(s |= n.subtreeFlags),
				(s |= n.flags),
				(n.return = e),
				(n = n.sibling);
	return (e.subtreeFlags |= s), (e.childLanes = a), t;
}
function mb(e, t, a) {
	var s = t.pendingProps;
	switch ((Vo(t), t.tag)) {
		case 16:
		case 15:
		case 0:
		case 11:
		case 7:
		case 8:
		case 12:
		case 9:
		case 14:
			return he(t), null;
		case 1:
			return he(t), null;
		case 3:
			return (
				(a = t.stateNode),
				(s = null),
				e !== null && (s = e.memoizedState.cache),
				t.memoizedState.cache !== s && (t.flags |= 2048),
				ea(Te),
				Us(),
				a.pendingContext &&
					((a.context = a.pendingContext), (a.pendingContext = null)),
				(e === null || e.child === null) &&
					(us(t)
						? Qt(t)
						: e === null ||
							(e.memoizedState.isDehydrated && !(t.flags & 256)) ||
							((t.flags |= 1024), Bc())),
				he(t),
				null
			);
		case 26: {
			var n = t.type,
				i = t.memoizedState;
			return (
				e === null
					? (Qt(t),
						i !== null ? (he(t), Ud(t, i)) : (he(t), $c(t, n, null, s, a)))
					: i
						? i !== e.memoizedState
							? (Qt(t), he(t), Ud(t, i))
							: (he(t), (t.flags &= -16777217))
						: ((e = e.memoizedProps),
							e !== s && Qt(t),
							he(t),
							$c(t, n, e, s, a)),
				null
			);
		}
		case 27:
			if (
				(ii(t),
				(a = Ea.current),
				(n = t.type),
				e !== null && t.stateNode != null)
			)
				e.memoizedProps !== s && Qt(t);
			else {
				if (!s) {
					if (t.stateNode === null) throw Error(A(166));
					return he(t), null;
				}
				(e = Lt.current),
					us(t) ? ud(t) : ((e = Sp(n, s, a)), (t.stateNode = e), Qt(t));
			}
			return he(t), null;
		case 5:
			if ((ii(t), (n = t.type), e !== null && t.stateNode != null))
				e.memoizedProps !== s && Qt(t);
			else {
				if (!s) {
					if (t.stateNode === null) throw Error(A(166));
					return he(t), null;
				}
				if (((i = Lt.current), us(t))) ud(t);
				else {
					var c = Ti(Ea.current);
					switch (i) {
						case 1:
							i = c.createElementNS("http://www.w3.org/2000/svg", n);
							break;
						case 2:
							i = c.createElementNS("http://www.w3.org/1998/Math/MathML", n);
							break;
						default:
							switch (n) {
								case "svg":
									i = c.createElementNS("http://www.w3.org/2000/svg", n);
									break;
								case "math":
									i = c.createElementNS(
										"http://www.w3.org/1998/Math/MathML",
										n,
									);
									break;
								case "script":
									(i = c.createElement("div")),
										(i.innerHTML = "<script></script>"),
										(i = i.removeChild(i.firstChild));
									break;
								case "select":
									(i =
										typeof s.is == "string"
											? c.createElement("select", { is: s.is })
											: c.createElement("select")),
										s.multiple
											? (i.multiple = !0)
											: s.size && (i.size = s.size);
									break;
								default:
									i =
										typeof s.is == "string"
											? c.createElement(n, { is: s.is })
											: c.createElement(n);
							}
					}
					(i[ke] = t), (i[We] = s);
					e: for (c = t.child; c !== null; ) {
						if (c.tag === 5 || c.tag === 6) i.appendChild(c.stateNode);
						else if (c.tag !== 4 && c.tag !== 27 && c.child !== null) {
							(c.child.return = c), (c = c.child);
							continue;
						}
						if (c === t) break;
						for (; c.sibling === null; ) {
							if (c.return === null || c.return === t) break e;
							c = c.return;
						}
						(c.sibling.return = c.return), (c = c.sibling);
					}
					t.stateNode = i;
					switch ((He(i, n, s), n)) {
						case "button":
						case "input":
						case "select":
						case "textarea":
							s = !!s.autoFocus;
							break;
						case "img":
							s = !0;
							break;
						default:
							s = !1;
					}
					s && Qt(t);
				}
			}
			return (
				he(t),
				$c(t, t.type, e === null ? null : e.memoizedProps, t.pendingProps, a),
				null
			);
		case 6:
			if (e && t.stateNode != null) e.memoizedProps !== s && Qt(t);
			else {
				if (typeof s != "string" && t.stateNode === null) throw Error(A(166));
				if (((e = Ea.current), us(t))) {
					if (
						((e = t.stateNode),
						(a = t.memoizedProps),
						(s = null),
						(n = Be),
						n !== null)
					)
						switch (n.tag) {
							case 27:
							case 5:
								s = n.memoizedProps;
						}
					(e[ke] = t),
						(e = !!(
							e.nodeValue === a ||
							(s !== null && s.suppressHydrationWarning === !0) ||
							yp(e.nodeValue, a)
						)),
						e || La(t, !0);
				} else (e = Ti(e).createTextNode(s)), (e[ke] = t), (t.stateNode = e);
			}
			return he(t), null;
		case 31:
			if (((a = t.memoizedState), e === null || e.memoizedState !== null)) {
				if (((s = us(t)), a !== null)) {
					if (e === null) {
						if (!s) throw Error(A(318));
						if (
							((e = t.memoizedState),
							(e = e !== null ? e.dehydrated : null),
							!e)
						)
							throw Error(A(557));
						e[ke] = t;
					} else
						Pa(), !(t.flags & 128) && (t.memoizedState = null), (t.flags |= 4);
					he(t), (e = !1);
				} else
					(a = Bc()),
						e !== null &&
							e.memoizedState !== null &&
							(e.memoizedState.hydrationErrors = a),
						(e = !0);
				if (!e) return t.flags & 256 ? (tt(t), t) : (tt(t), null);
				if (t.flags & 128) throw Error(A(558));
			}
			return he(t), null;
		case 13:
			if (
				((s = t.memoizedState),
				e === null ||
					(e.memoizedState !== null && e.memoizedState.dehydrated !== null))
			) {
				if (((n = us(t)), s !== null && s.dehydrated !== null)) {
					if (e === null) {
						if (!n) throw Error(A(318));
						if (
							((n = t.memoizedState),
							(n = n !== null ? n.dehydrated : null),
							!n)
						)
							throw Error(A(317));
						n[ke] = t;
					} else
						Pa(), !(t.flags & 128) && (t.memoizedState = null), (t.flags |= 4);
					he(t), (n = !1);
				} else
					(n = Bc()),
						e !== null &&
							e.memoizedState !== null &&
							(e.memoizedState.hydrationErrors = n),
						(n = !0);
				if (!n) return t.flags & 256 ? (tt(t), t) : (tt(t), null);
			}
			return (
				tt(t),
				t.flags & 128
					? ((t.lanes = a), t)
					: ((a = s !== null),
						(e = e !== null && e.memoizedState !== null),
						a &&
							((s = t.child),
							(n = null),
							s.alternate !== null &&
								s.alternate.memoizedState !== null &&
								s.alternate.memoizedState.cachePool !== null &&
								(n = s.alternate.memoizedState.cachePool.pool),
							(i = null),
							s.memoizedState !== null &&
								s.memoizedState.cachePool !== null &&
								(i = s.memoizedState.cachePool.pool),
							i !== n && (s.flags |= 2048)),
						a !== e && a && (t.child.flags |= 8192),
						Cn(t, t.updateQueue),
						he(t),
						null)
			);
		case 4:
			return Us(), e === null && xu(t.stateNode.containerInfo), he(t), null;
		case 10:
			return ea(t.type), he(t), null;
		case 19:
			if ((ze(Ne), (s = t.memoizedState), s === null)) return he(t), null;
			if (((n = (t.flags & 128) !== 0), (i = s.rendering), i === null))
				if (n) dl(s, !1);
				else {
					if (je !== 0 || (e !== null && e.flags & 128))
						for (e = t.child; e !== null; ) {
							if (((i = pi(e)), i !== null)) {
								for (
									t.flags |= 128,
										dl(s, !1),
										e = i.updateQueue,
										t.updateQueue = e,
										Cn(t, e),
										t.subtreeFlags = 0,
										e = a,
										a = t.child;
									a !== null;
								)
									zm(a, e), (a = a.sibling);
								return (
									de(Ne, (Ne.current & 1) | 2),
									I && Kt(t, s.treeForkCount),
									t.child
								);
							}
							e = e.sibling;
						}
					s.tail !== null &&
						lt() > ji &&
						((t.flags |= 128), (n = !0), dl(s, !1), (t.lanes = 4194304));
				}
			else {
				if (!n)
					if (((e = pi(i)), e !== null)) {
						if (
							((t.flags |= 128),
							(n = !0),
							(e = e.updateQueue),
							(t.updateQueue = e),
							Cn(t, e),
							dl(s, !0),
							s.tail === null && s.tailMode === "hidden" && !i.alternate && !I)
						)
							return he(t), null;
					} else
						2 * lt() - s.renderingStartTime > ji &&
							a !== 536870912 &&
							((t.flags |= 128), (n = !0), dl(s, !1), (t.lanes = 4194304));
				s.isBackwards
					? ((i.sibling = t.child), (t.child = i))
					: ((e = s.last),
						e !== null ? (e.sibling = i) : (t.child = i),
						(s.last = i));
			}
			return s.tail !== null
				? ((e = s.tail),
					(s.rendering = e),
					(s.tail = e.sibling),
					(s.renderingStartTime = lt()),
					(e.sibling = null),
					(a = Ne.current),
					de(Ne, n ? (a & 1) | 2 : a & 1),
					I && Kt(t, s.treeForkCount),
					e)
				: (he(t), null);
		case 22:
		case 23:
			return (
				tt(t),
				Ko(),
				(s = t.memoizedState !== null),
				e !== null
					? (e.memoizedState !== null) !== s && (t.flags |= 8192)
					: s && (t.flags |= 8192),
				s
					? a & 536870912 &&
						!(t.flags & 128) &&
						(he(t), t.subtreeFlags & 6 && (t.flags |= 8192))
					: he(t),
				(a = t.updateQueue),
				a !== null && Cn(t, a.retryQueue),
				(a = null),
				e !== null &&
					e.memoizedState !== null &&
					e.memoizedState.cachePool !== null &&
					(a = e.memoizedState.cachePool.pool),
				(s = null),
				t.memoizedState !== null &&
					t.memoizedState.cachePool !== null &&
					(s = t.memoizedState.cachePool.pool),
				s !== a && (t.flags |= 2048),
				e !== null && ze(Ja),
				null
			);
		case 24:
			return (
				(a = null),
				e !== null && (a = e.memoizedState.cache),
				t.memoizedState.cache !== a && (t.flags |= 2048),
				ea(Te),
				he(t),
				null
			);
		case 25:
			return null;
		case 30:
			return null;
	}
	throw Error(A(156, t.tag));
}
function hb(e, t) {
	switch ((Vo(t), t.tag)) {
		case 1:
			return (
				(e = t.flags), e & 65536 ? ((t.flags = (e & -65537) | 128), t) : null
			);
		case 3:
			return (
				ea(Te),
				Us(),
				(e = t.flags),
				e & 65536 && !(e & 128) ? ((t.flags = (e & -65537) | 128), t) : null
			);
		case 26:
		case 27:
		case 5:
			return ii(t), null;
		case 31:
			if (t.memoizedState !== null) {
				if ((tt(t), t.alternate === null)) throw Error(A(340));
				Pa();
			}
			return (
				(e = t.flags), e & 65536 ? ((t.flags = (e & -65537) | 128), t) : null
			);
		case 13:
			if ((tt(t), (e = t.memoizedState), e !== null && e.dehydrated !== null)) {
				if (t.alternate === null) throw Error(A(340));
				Pa();
			}
			return (
				(e = t.flags), e & 65536 ? ((t.flags = (e & -65537) | 128), t) : null
			);
		case 19:
			return ze(Ne), null;
		case 4:
			return Us(), null;
		case 10:
			return ea(t.type), null;
		case 22:
		case 23:
			return (
				tt(t),
				Ko(),
				e !== null && ze(Ja),
				(e = t.flags),
				e & 65536 ? ((t.flags = (e & -65537) | 128), t) : null
			);
		case 24:
			return ea(Te), null;
		case 25:
			return null;
		default:
			return null;
	}
}
function zh(e, t) {
	switch ((Vo(t), t.tag)) {
		case 3:
			ea(Te), Us();
			break;
		case 26:
		case 27:
		case 5:
			ii(t);
			break;
		case 4:
			Us();
			break;
		case 31:
			t.memoizedState !== null && tt(t);
			break;
		case 13:
			tt(t);
			break;
		case 19:
			ze(Ne);
			break;
		case 10:
			ea(t.type);
			break;
		case 22:
		case 23:
			tt(t), Ko(), e !== null && ze(Ja);
			break;
		case 24:
			ea(Te);
	}
}
function nn(e, t) {
	try {
		var a = t.updateQueue,
			s = a !== null ? a.lastEffect : null;
		if (s !== null) {
			var n = s.next;
			a = n;
			do {
				if ((a.tag & e) === e) {
					s = void 0;
					var i = a.create,
						c = a.inst;
					(s = i()), (c.destroy = s);
				}
				a = a.next;
			} while (a !== n);
		}
	} catch (r) {
		le(t, t.return, r);
	}
}
function ka(e, t, a) {
	try {
		var s = t.updateQueue,
			n = s !== null ? s.lastEffect : null;
		if (n !== null) {
			var i = n.next;
			s = i;
			do {
				if ((s.tag & e) === e) {
					var c = s.inst,
						r = c.destroy;
					if (r !== void 0) {
						(c.destroy = void 0), (n = t);
						var o = a,
							u = r;
						try {
							u();
						} catch (h) {
							le(n, o, h);
						}
					}
				}
				s = s.next;
			} while (s !== i);
		}
	} catch (h) {
		le(t, t.return, h);
	}
}
function Uh(e) {
	var t = e.updateQueue;
	if (t !== null) {
		var a = e.stateNode;
		try {
			Qm(t, a);
		} catch (s) {
			le(e, e.return, s);
		}
	}
}
function Lh(e, t, a) {
	(a.props = as(e.type, e.memoizedProps)), (a.state = e.memoizedState);
	try {
		a.componentWillUnmount();
	} catch (s) {
		le(e, t, s);
	}
}
function Ol(e, t) {
	try {
		var a = e.ref;
		if (a !== null) {
			switch (e.tag) {
				case 26:
				case 27:
				case 5: {
					var s = e.stateNode;
					break;
				}
				case 30:
					s = e.stateNode;
					break;
				default:
					s = e.stateNode;
			}
			typeof a == "function" ? (e.refCleanup = a(s)) : (a.current = s);
		}
	} catch (n) {
		le(e, t, n);
	}
}
function Ut(e, t) {
	var a = e.ref,
		s = e.refCleanup;
	if (a !== null)
		if (typeof s == "function")
			try {
				s();
			} catch (n) {
				le(e, t, n);
			} finally {
				(e.refCleanup = null),
					(e = e.alternate),
					e != null && (e.refCleanup = null);
			}
		else if (typeof a == "function")
			try {
				a(null);
			} catch (n) {
				le(e, t, n);
			}
		else a.current = null;
}
function kh(e) {
	var t = e.type,
		a = e.memoizedProps,
		s = e.stateNode;
	try {
		switch (t) {
			case "button":
			case "input":
			case "select":
			case "textarea":
				a.autoFocus && s.focus();
				break;
			case "img":
				a.src ? (s.src = a.src) : a.srcSet && (s.srcset = a.srcSet);
		}
	} catch (n) {
		le(e, e.return, n);
	}
}
function Kc(e, t, a) {
	try {
		var s = e.stateNode;
		Lb(s, e.type, a, t), (s[We] = t);
	} catch (n) {
		le(e, e.return, n);
	}
}
function Bh(e) {
	return (
		e.tag === 5 ||
		e.tag === 3 ||
		e.tag === 26 ||
		(e.tag === 27 && Ha(e.type)) ||
		e.tag === 4
	);
}
function Jc(e) {
	e: for (;;) {
		for (; e.sibling === null; ) {
			if (e.return === null || Bh(e.return)) return null;
			e = e.return;
		}
		for (
			e.sibling.return = e.return, e = e.sibling;
			e.tag !== 5 && e.tag !== 6 && e.tag !== 18;
		) {
			if (
				(e.tag === 27 && Ha(e.type)) ||
				e.flags & 2 ||
				e.child === null ||
				e.tag === 4
			)
				continue e;
			(e.child.return = e), (e = e.child);
		}
		if (!(e.flags & 2)) return e.stateNode;
	}
}
function Fr(e, t, a) {
	var s = e.tag;
	if (s === 5 || s === 6)
		(e = e.stateNode),
			t
				? (a.nodeType === 9
						? a.body
						: a.nodeName === "HTML"
							? a.ownerDocument.body
							: a
					).insertBefore(e, t)
				: ((t =
						a.nodeType === 9
							? a.body
							: a.nodeName === "HTML"
								? a.ownerDocument.body
								: a),
					t.appendChild(e),
					(a = a._reactRootContainer),
					a != null || t.onclick !== null || (t.onclick = Wt));
	else if (
		s !== 4 &&
		(s === 27 && Ha(e.type) && ((a = e.stateNode), (t = null)),
		(e = e.child),
		e !== null)
	)
		for (Fr(e, t, a), e = e.sibling; e !== null; ) Fr(e, t, a), (e = e.sibling);
}
function vi(e, t, a) {
	var s = e.tag;
	if (s === 5 || s === 6)
		(e = e.stateNode), t ? a.insertBefore(e, t) : a.appendChild(e);
	else if (
		s !== 4 &&
		(s === 27 && Ha(e.type) && (a = e.stateNode), (e = e.child), e !== null)
	)
		for (vi(e, t, a), e = e.sibling; e !== null; ) vi(e, t, a), (e = e.sibling);
}
function qh(e) {
	var t = e.stateNode,
		a = e.memoizedProps;
	try {
		for (var s = e.type, n = t.attributes; n.length; )
			t.removeAttributeNode(n[0]);
		He(t, s, a), (t[ke] = e), (t[We] = a);
	} catch (i) {
		le(e, e.return, i);
	}
}
var Jt = !1,
	Ce = !1,
	Fc = !1,
	Ld = typeof WeakSet == "function" ? WeakSet : Set,
	De = null;
function pb(e, t) {
	if (((e = e.containerInfo), (so = Oi), (e = Cm(e)), Bo(e))) {
		if ("selectionStart" in e)
			var a = { start: e.selectionStart, end: e.selectionEnd };
		else
			e: {
				a = ((a = e.ownerDocument) && a.defaultView) || window;
				var s = a.getSelection && a.getSelection();
				if (s && s.rangeCount !== 0) {
					a = s.anchorNode;
					var n = s.anchorOffset,
						i = s.focusNode;
					s = s.focusOffset;
					try {
						a.nodeType, i.nodeType;
					} catch {
						a = null;
						break e;
					}
					var c = 0,
						r = -1,
						o = -1,
						u = 0,
						h = 0,
						m = e,
						x = null;
					t: for (;;) {
						for (
							var g;
							m !== a || (n !== 0 && m.nodeType !== 3) || (r = c + n),
								m !== i || (s !== 0 && m.nodeType !== 3) || (o = c + s),
								m.nodeType === 3 && (c += m.nodeValue.length),
								(g = m.firstChild) !== null;
						)
							(x = m), (m = g);
						for (;;) {
							if (m === e) break t;
							if (
								(x === a && ++u === n && (r = c),
								x === i && ++h === s && (o = c),
								(g = m.nextSibling) !== null)
							)
								break;
							(m = x), (x = m.parentNode);
						}
						m = g;
					}
					a = r === -1 || o === -1 ? null : { start: r, end: o };
				} else a = null;
			}
		a = a || { start: 0, end: 0 };
	} else a = null;
	for (
		lo = { focusedElem: e, selectionRange: a }, Oi = !1, De = t;
		De !== null;
	)
		if (((t = De), (e = t.child), (t.subtreeFlags & 1028) !== 0 && e !== null))
			(e.return = t), (De = e);
		else
			for (; De !== null; ) {
				switch (((t = De), (i = t.alternate), (e = t.flags), t.tag)) {
					case 0:
						if (
							e & 4 &&
							((e = t.updateQueue),
							(e = e !== null ? e.events : null),
							e !== null)
						)
							for (a = 0; a < e.length; a++)
								(n = e[a]), (n.ref.impl = n.nextImpl);
						break;
					case 11:
					case 15:
						break;
					case 1:
						if (e & 1024 && i !== null) {
							(e = void 0),
								(a = t),
								(n = i.memoizedProps),
								(i = i.memoizedState),
								(s = a.stateNode);
							try {
								var N = as(a.type, n);
								(e = s.getSnapshotBeforeUpdate(N, i)),
									(s.__reactInternalSnapshotBeforeUpdate = e);
							} catch (E) {
								le(a, a.return, E);
							}
						}
						break;
					case 3:
						if (e & 1024) {
							if (((e = t.stateNode.containerInfo), (a = e.nodeType), a === 9))
								io(e);
							else if (a === 1)
								switch (e.nodeName) {
									case "HEAD":
									case "HTML":
									case "BODY":
										io(e);
										break;
									default:
										e.textContent = "";
								}
						}
						break;
					case 5:
					case 26:
					case 27:
					case 6:
					case 4:
					case 17:
						break;
					default:
						if (e & 1024) throw Error(A(163));
				}
				if (((e = t.sibling), e !== null)) {
					(e.return = t.return), (De = e);
					break;
				}
				De = t.return;
			}
}
function Hh(e, t, a) {
	var s = a.flags;
	switch (a.tag) {
		case 0:
		case 11:
		case 15:
			Zt(e, a), s & 4 && nn(5, a);
			break;
		case 1:
			if ((Zt(e, a), s & 4))
				if (((e = a.stateNode), t === null))
					try {
						e.componentDidMount();
					} catch (c) {
						le(a, a.return, c);
					}
				else {
					var n = as(a.type, t.memoizedProps);
					t = t.memoizedState;
					try {
						e.componentDidUpdate(n, t, e.__reactInternalSnapshotBeforeUpdate);
					} catch (c) {
						le(a, a.return, c);
					}
				}
			s & 64 && Uh(a), s & 512 && Ol(a, a.return);
			break;
		case 3:
			if ((Zt(e, a), s & 64 && ((e = a.updateQueue), e !== null))) {
				if (((t = null), a.child !== null))
					switch (a.child.tag) {
						case 27:
						case 5:
							t = a.child.stateNode;
							break;
						case 1:
							t = a.child.stateNode;
					}
				try {
					Qm(e, t);
				} catch (c) {
					le(a, a.return, c);
				}
			}
			break;
		case 27:
			t === null && s & 4 && qh(a);
		case 26:
		case 5:
			Zt(e, a), t === null && s & 4 && kh(a), s & 512 && Ol(a, a.return);
			break;
		case 12:
			Zt(e, a);
			break;
		case 31:
			Zt(e, a), s & 4 && Vh(e, a);
			break;
		case 13:
			Zt(e, a),
				s & 4 && Qh(e, a),
				s & 64 &&
					((e = a.memoizedState),
					e !== null &&
						((e = e.dehydrated),
						e !== null && ((a = wb.bind(null, a)), Qb(e, a))));
			break;
		case 22:
			if (((s = a.memoizedState !== null || Jt), !s)) {
				(t = (t !== null && t.memoizedState !== null) || Ce), (n = Jt);
				var i = Ce;
				(Jt = s),
					(Ce = t) && !i ? $t(e, a, (a.subtreeFlags & 8772) !== 0) : Zt(e, a),
					(Jt = n),
					(Ce = i);
			}
			break;
		case 30:
			break;
		default:
			Zt(e, a);
	}
}
function Yh(e) {
	var t = e.alternate;
	t !== null && ((e.alternate = null), Yh(t)),
		(e.child = null),
		(e.deletions = null),
		(e.sibling = null),
		e.tag === 5 && ((t = e.stateNode), t !== null && Do(t)),
		(e.stateNode = null),
		(e.return = null),
		(e.dependencies = null),
		(e.memoizedProps = null),
		(e.memoizedState = null),
		(e.pendingProps = null),
		(e.stateNode = null),
		(e.updateQueue = null);
}
var be = null,
	Ke = !1;
function Xt(e, t, a) {
	for (a = a.child; a !== null; ) Gh(e, t, a), (a = a.sibling);
}
function Gh(e, t, a) {
	if (nt && typeof nt.onCommitFiberUnmount == "function")
		try {
			nt.onCommitFiberUnmount(Pl, a);
		} catch {}
	switch (a.tag) {
		case 26:
			Ce || Ut(a, t),
				Xt(e, t, a),
				a.memoizedState
					? a.memoizedState.count--
					: a.stateNode && ((a = a.stateNode), a.parentNode.removeChild(a));
			break;
		case 27: {
			Ce || Ut(a, t);
			var s = be,
				n = Ke;
			Ha(a.type) && ((be = a.stateNode), (Ke = !1)),
				Xt(e, t, a),
				Ul(a.stateNode),
				(be = s),
				(Ke = n);
			break;
		}
		case 5:
			Ce || Ut(a, t);
		case 6:
			if (
				((s = be),
				(n = Ke),
				(be = null),
				Xt(e, t, a),
				(be = s),
				(Ke = n),
				be !== null)
			)
				if (Ke)
					try {
						(be.nodeType === 9
							? be.body
							: be.nodeName === "HTML"
								? be.ownerDocument.body
								: be
						).removeChild(a.stateNode);
					} catch (i) {
						le(a, t, i);
					}
				else
					try {
						be.removeChild(a.stateNode);
					} catch (i) {
						le(a, t, i);
					}
			break;
		case 18:
			be !== null &&
				(Ke
					? ((e = be),
						Jd(
							e.nodeType === 9
								? e.body
								: e.nodeName === "HTML"
									? e.ownerDocument.body
									: e,
							a.stateNode,
						),
						Xs(e))
					: Jd(be, a.stateNode));
			break;
		case 4:
			(s = be),
				(n = Ke),
				(be = a.stateNode.containerInfo),
				(Ke = !0),
				Xt(e, t, a),
				(be = s),
				(Ke = n);
			break;
		case 0:
		case 11:
		case 14:
		case 15:
			ka(2, a, t), Ce || ka(4, a, t), Xt(e, t, a);
			break;
		case 1:
			Ce ||
				(Ut(a, t),
				(s = a.stateNode),
				typeof s.componentWillUnmount == "function" && Lh(a, t, s)),
				Xt(e, t, a);
			break;
		case 21:
			Xt(e, t, a);
			break;
		case 22:
			(Ce = (s = Ce) || a.memoizedState !== null), Xt(e, t, a), (Ce = s);
			break;
		default:
			Xt(e, t, a);
	}
}
function Vh(e, t) {
	if (
		t.memoizedState === null &&
		((e = t.alternate), e !== null && ((e = e.memoizedState), e !== null))
	) {
		e = e.dehydrated;
		try {
			Xs(e);
		} catch (a) {
			le(t, t.return, a);
		}
	}
}
function Qh(e, t) {
	if (
		t.memoizedState === null &&
		((e = t.alternate),
		e !== null &&
			((e = e.memoizedState), e !== null && ((e = e.dehydrated), e !== null)))
	)
		try {
			Xs(e);
		} catch (a) {
			le(t, t.return, a);
		}
}
function xb(e) {
	switch (e.tag) {
		case 31:
		case 13:
		case 19: {
			var t = e.stateNode;
			return t === null && (t = e.stateNode = new Ld()), t;
		}
		case 22:
			return (
				(e = e.stateNode),
				(t = e._retryCache),
				t === null && (t = e._retryCache = new Ld()),
				t
			);
		default:
			throw Error(A(435, e.tag));
	}
}
function Tn(e, t) {
	var a = xb(e);
	t.forEach((s) => {
		if (!a.has(s)) {
			a.add(s);
			var n = Eb.bind(null, e, s);
			s.then(n, n);
		}
	});
}
function Ze(e, t) {
	var a = t.deletions;
	if (a !== null)
		for (var s = 0; s < a.length; s++) {
			var n = a[s],
				i = e,
				c = t,
				r = c;
			e: for (; r !== null; ) {
				switch (r.tag) {
					case 27:
						if (Ha(r.type)) {
							(be = r.stateNode), (Ke = !1);
							break e;
						}
						break;
					case 5:
						(be = r.stateNode), (Ke = !1);
						break e;
					case 3:
					case 4:
						(be = r.stateNode.containerInfo), (Ke = !0);
						break e;
				}
				r = r.return;
			}
			if (be === null) throw Error(A(160));
			Gh(i, c, n),
				(be = null),
				(Ke = !1),
				(i = n.alternate),
				i !== null && (i.return = null),
				(n.return = null);
		}
	if (t.subtreeFlags & 13886)
		for (t = t.child; t !== null; ) Xh(t, e), (t = t.sibling);
}
var Tt = null;
function Xh(e, t) {
	var a = e.alternate,
		s = e.flags;
	switch (e.tag) {
		case 0:
		case 11:
		case 14:
		case 15:
			Ze(t, e),
				$e(e),
				s & 4 && (ka(3, e, e.return), nn(3, e), ka(5, e, e.return));
			break;
		case 1:
			Ze(t, e),
				$e(e),
				s & 512 && (Ce || a === null || Ut(a, a.return)),
				s & 64 &&
					Jt &&
					((e = e.updateQueue),
					e !== null &&
						((s = e.callbacks),
						s !== null &&
							((a = e.shared.hiddenCallbacks),
							(e.shared.hiddenCallbacks = a === null ? s : a.concat(s)))));
			break;
		case 26: {
			var n = Tt;
			if (
				(Ze(t, e),
				$e(e),
				s & 512 && (Ce || a === null || Ut(a, a.return)),
				s & 4)
			) {
				var i = a !== null ? a.memoizedState : null;
				if (((s = e.memoizedState), a === null))
					if (s === null)
						if (e.stateNode === null) {
							e: {
								(s = e.type), (a = e.memoizedProps), (n = n.ownerDocument || n);
								t: switch (s) {
									case "title":
										(i = n.getElementsByTagName("title")[0]),
											(!i ||
												i[tn] ||
												i[ke] ||
												i.namespaceURI === "http://www.w3.org/2000/svg" ||
												i.hasAttribute("itemprop")) &&
												((i = n.createElement(s)),
												n.head.insertBefore(
													i,
													n.querySelector("head > title"),
												)),
											He(i, s, a),
											(i[ke] = e),
											Me(i),
											(s = i);
										break e;
									case "link": {
										var c = af("link", "href", n).get(s + (a.href || ""));
										if (c) {
											for (var r = 0; r < c.length; r++)
												if (
													((i = c[r]),
													i.getAttribute("href") ===
														(a.href == null || a.href === "" ? null : a.href) &&
														i.getAttribute("rel") ===
															(a.rel == null ? null : a.rel) &&
														i.getAttribute("title") ===
															(a.title == null ? null : a.title) &&
														i.getAttribute("crossorigin") ===
															(a.crossOrigin == null ? null : a.crossOrigin))
												) {
													c.splice(r, 1);
													break t;
												}
										}
										(i = n.createElement(s)),
											He(i, s, a),
											n.head.appendChild(i);
										break;
									}
									case "meta":
										if (
											(c = af("meta", "content", n).get(s + (a.content || "")))
										) {
											for (r = 0; r < c.length; r++)
												if (
													((i = c[r]),
													i.getAttribute("content") ===
														(a.content == null ? null : "" + a.content) &&
														i.getAttribute("name") ===
															(a.name == null ? null : a.name) &&
														i.getAttribute("property") ===
															(a.property == null ? null : a.property) &&
														i.getAttribute("http-equiv") ===
															(a.httpEquiv == null ? null : a.httpEquiv) &&
														i.getAttribute("charset") ===
															(a.charSet == null ? null : a.charSet))
												) {
													c.splice(r, 1);
													break t;
												}
										}
										(i = n.createElement(s)),
											He(i, s, a),
											n.head.appendChild(i);
										break;
									default:
										throw Error(A(468, s));
								}
								(i[ke] = e), Me(i), (s = i);
							}
							e.stateNode = s;
						} else sf(n, e.type, e.stateNode);
					else e.stateNode = tf(n, s, e.memoizedProps);
				else
					i !== s
						? (i === null
								? a.stateNode !== null &&
									((a = a.stateNode), a.parentNode.removeChild(a))
								: i.count--,
							s === null
								? sf(n, e.type, e.stateNode)
								: tf(n, s, e.memoizedProps))
						: s === null &&
							e.stateNode !== null &&
							Kc(e, e.memoizedProps, a.memoizedProps);
			}
			break;
		}
		case 27:
			Ze(t, e),
				$e(e),
				s & 512 && (Ce || a === null || Ut(a, a.return)),
				a !== null && s & 4 && Kc(e, e.memoizedProps, a.memoizedProps);
			break;
		case 5:
			if (
				(Ze(t, e),
				$e(e),
				s & 512 && (Ce || a === null || Ut(a, a.return)),
				e.flags & 32)
			) {
				n = e.stateNode;
				try {
					ks(n, "");
				} catch (N) {
					le(e, e.return, N);
				}
			}
			s & 4 &&
				e.stateNode != null &&
				((n = e.memoizedProps), Kc(e, n, a !== null ? a.memoizedProps : n)),
				s & 1024 && (Fc = !0);
			break;
		case 6:
			if ((Ze(t, e), $e(e), s & 4)) {
				if (e.stateNode === null) throw Error(A(162));
				(s = e.memoizedProps), (a = e.stateNode);
				try {
					a.nodeValue = s;
				} catch (N) {
					le(e, e.return, N);
				}
			}
			break;
		case 3:
			if (
				((Jn = null),
				(n = Tt),
				(Tt = _i(t.containerInfo)),
				Ze(t, e),
				(Tt = n),
				$e(e),
				s & 4 && a !== null && a.memoizedState.isDehydrated)
			)
				try {
					Xs(t.containerInfo);
				} catch (N) {
					le(e, e.return, N);
				}
			Fc && ((Fc = !1), Zh(e));
			break;
		case 4:
			(s = Tt), (Tt = _i(e.stateNode.containerInfo)), Ze(t, e), $e(e), (Tt = s);
			break;
		case 12:
			Ze(t, e), $e(e);
			break;
		case 31:
			Ze(t, e),
				$e(e),
				s & 4 &&
					((s = e.updateQueue),
					s !== null && ((e.updateQueue = null), Tn(e, s)));
			break;
		case 13:
			Ze(t, e),
				$e(e),
				e.child.flags & 8192 &&
					(e.memoizedState !== null) !=
						(a !== null && a.memoizedState !== null) &&
					(Ji = lt()),
				s & 4 &&
					((s = e.updateQueue),
					s !== null && ((e.updateQueue = null), Tn(e, s)));
			break;
		case 22: {
			n = e.memoizedState !== null;
			var o = a !== null && a.memoizedState !== null,
				u = Jt,
				h = Ce;
			if (
				((Jt = u || n),
				(Ce = h || o),
				Ze(t, e),
				(Ce = h),
				(Jt = u),
				$e(e),
				s & 8192)
			)
				e: for (
					t = e.stateNode,
						t._visibility = n ? t._visibility & -2 : t._visibility | 1,
						n && (a === null || o || Jt || Ce || Za(e)),
						a = null,
						t = e;
					;
				) {
					if (t.tag === 5 || t.tag === 26) {
						if (a === null) {
							o = a = t;
							try {
								if (((i = o.stateNode), n))
									(c = i.style),
										typeof c.setProperty == "function"
											? c.setProperty("display", "none", "important")
											: (c.display = "none");
								else {
									r = o.stateNode;
									var m = o.memoizedProps.style,
										x =
											m != null && Object.hasOwn(m, "display")
												? m.display
												: null;
									r.style.display =
										x == null || typeof x == "boolean" ? "" : ("" + x).trim();
								}
							} catch (N) {
								le(o, o.return, N);
							}
						}
					} else if (t.tag === 6) {
						if (a === null) {
							o = t;
							try {
								o.stateNode.nodeValue = n ? "" : o.memoizedProps;
							} catch (N) {
								le(o, o.return, N);
							}
						}
					} else if (t.tag === 18) {
						if (a === null) {
							o = t;
							try {
								var g = o.stateNode;
								n ? Fd(g, !0) : Fd(o.stateNode, !1);
							} catch (N) {
								le(o, o.return, N);
							}
						}
					} else if (
						((t.tag !== 22 && t.tag !== 23) ||
							t.memoizedState === null ||
							t === e) &&
						t.child !== null
					) {
						(t.child.return = t), (t = t.child);
						continue;
					}
					if (t === e) break;
					for (; t.sibling === null; ) {
						if (t.return === null || t.return === e) break e;
						a === t && (a = null), (t = t.return);
					}
					a === t && (a = null), (t.sibling.return = t.return), (t = t.sibling);
				}
			s & 4 &&
				((s = e.updateQueue),
				s !== null &&
					((a = s.retryQueue),
					a !== null && ((s.retryQueue = null), Tn(e, a))));
			break;
		}
		case 19:
			Ze(t, e),
				$e(e),
				s & 4 &&
					((s = e.updateQueue),
					s !== null && ((e.updateQueue = null), Tn(e, s)));
			break;
		case 30:
			break;
		case 21:
			break;
		default:
			Ze(t, e), $e(e);
	}
}
function $e(e) {
	var t = e.flags;
	if (t & 2) {
		try {
			for (var a, s = e.return; s !== null; ) {
				if (Bh(s)) {
					a = s;
					break;
				}
				s = s.return;
			}
			if (a == null) throw Error(A(160));
			switch (a.tag) {
				case 27: {
					var n = a.stateNode,
						i = Jc(e);
					vi(e, i, n);
					break;
				}
				case 5: {
					var c = a.stateNode;
					a.flags & 32 && (ks(c, ""), (a.flags &= -33));
					var r = Jc(e);
					vi(e, r, c);
					break;
				}
				case 3:
				case 4: {
					var o = a.stateNode.containerInfo,
						u = Jc(e);
					Fr(e, u, o);
					break;
				}
				default:
					throw Error(A(161));
			}
		} catch (h) {
			le(e, e.return, h);
		}
		e.flags &= -3;
	}
	t & 4096 && (e.flags &= -4097);
}
function Zh(e) {
	if (e.subtreeFlags & 1024)
		for (e = e.child; e !== null; ) {
			var t = e;
			Zh(t),
				t.tag === 5 && t.flags & 1024 && t.stateNode.reset(),
				(e = e.sibling);
		}
}
function Zt(e, t) {
	if (t.subtreeFlags & 8772)
		for (t = t.child; t !== null; ) Hh(e, t.alternate, t), (t = t.sibling);
}
function Za(e) {
	for (e = e.child; e !== null; ) {
		var t = e;
		switch (t.tag) {
			case 0:
			case 11:
			case 14:
			case 15:
				ka(4, t, t.return), Za(t);
				break;
			case 1: {
				Ut(t, t.return);
				var a = t.stateNode;
				typeof a.componentWillUnmount == "function" && Lh(t, t.return, a),
					Za(t);
				break;
			}
			case 27:
				Ul(t.stateNode);
			case 26:
			case 5:
				Ut(t, t.return), Za(t);
				break;
			case 22:
				t.memoizedState === null && Za(t);
				break;
			case 30:
				Za(t);
				break;
			default:
				Za(t);
		}
		e = e.sibling;
	}
}
function $t(e, t, a) {
	for (a = a && (t.subtreeFlags & 8772) !== 0, t = t.child; t !== null; ) {
		var s = t.alternate,
			n = e,
			i = t,
			c = i.flags;
		switch (i.tag) {
			case 0:
			case 11:
			case 15:
				$t(n, i, a), nn(4, i);
				break;
			case 1:
				if (
					($t(n, i, a),
					(s = i),
					(n = s.stateNode),
					typeof n.componentDidMount == "function")
				)
					try {
						n.componentDidMount();
					} catch (u) {
						le(s, s.return, u);
					}
				if (((s = i), (n = s.updateQueue), n !== null)) {
					var r = s.stateNode;
					try {
						var o = n.shared.hiddenCallbacks;
						if (o !== null)
							for (n.shared.hiddenCallbacks = null, n = 0; n < o.length; n++)
								Vm(o[n], r);
					} catch (u) {
						le(s, s.return, u);
					}
				}
				a && c & 64 && Uh(i), Ol(i, i.return);
				break;
			case 27:
				qh(i);
			case 26:
			case 5:
				$t(n, i, a), a && s === null && c & 4 && kh(i), Ol(i, i.return);
				break;
			case 12:
				$t(n, i, a);
				break;
			case 31:
				$t(n, i, a), a && c & 4 && Vh(n, i);
				break;
			case 13:
				$t(n, i, a), a && c & 4 && Qh(n, i);
				break;
			case 22:
				i.memoizedState === null && $t(n, i, a), Ol(i, i.return);
				break;
			case 30:
				break;
			default:
				$t(n, i, a);
		}
		t = t.sibling;
	}
}
function uu(e, t) {
	var a = null;
	e !== null &&
		e.memoizedState !== null &&
		e.memoizedState.cachePool !== null &&
		(a = e.memoizedState.cachePool.pool),
		(e = null),
		t.memoizedState !== null &&
			t.memoizedState.cachePool !== null &&
			(e = t.memoizedState.cachePool.pool),
		e !== a && (e != null && e.refCount++, a != null && sn(a));
}
function du(e, t) {
	(e = null),
		t.alternate !== null && (e = t.alternate.memoizedState.cache),
		(t = t.memoizedState.cache),
		t !== e && (t.refCount++, e != null && sn(e));
}
function Ct(e, t, a, s) {
	if (t.subtreeFlags & 10256)
		for (t = t.child; t !== null; ) $h(e, t, a, s), (t = t.sibling);
}
function $h(e, t, a, s) {
	var n = t.flags;
	switch (t.tag) {
		case 0:
		case 11:
		case 15:
			Ct(e, t, a, s), n & 2048 && nn(9, t);
			break;
		case 1:
			Ct(e, t, a, s);
			break;
		case 3:
			Ct(e, t, a, s),
				n & 2048 &&
					((e = null),
					t.alternate !== null && (e = t.alternate.memoizedState.cache),
					(t = t.memoizedState.cache),
					t !== e && (t.refCount++, e != null && sn(e)));
			break;
		case 12:
			if (n & 2048) {
				Ct(e, t, a, s), (e = t.stateNode);
				try {
					var i = t.memoizedProps,
						c = i.id,
						r = i.onPostCommit;
					typeof r == "function" &&
						r(
							c,
							t.alternate === null ? "mount" : "update",
							e.passiveEffectDuration,
							-0,
						);
				} catch (o) {
					le(t, t.return, o);
				}
			} else Ct(e, t, a, s);
			break;
		case 31:
			Ct(e, t, a, s);
			break;
		case 13:
			Ct(e, t, a, s);
			break;
		case 23:
			break;
		case 22:
			(i = t.stateNode),
				(c = t.alternate),
				t.memoizedState !== null
					? i._visibility & 2
						? Ct(e, t, a, s)
						: Dl(e, t)
					: i._visibility & 2
						? Ct(e, t, a, s)
						: ((i._visibility |= 2),
							hs(e, t, a, s, (t.subtreeFlags & 10256) !== 0 || !1)),
				n & 2048 && uu(c, t);
			break;
		case 24:
			Ct(e, t, a, s), n & 2048 && du(t.alternate, t);
			break;
		default:
			Ct(e, t, a, s);
	}
}
function hs(e, t, a, s, n) {
	for (
		n = n && ((t.subtreeFlags & 10256) !== 0 || !1), t = t.child;
		t !== null;
	) {
		var i = e,
			c = t,
			r = a,
			o = s,
			u = c.flags;
		switch (c.tag) {
			case 0:
			case 11:
			case 15:
				hs(i, c, r, o, n), nn(8, c);
				break;
			case 23:
				break;
			case 22: {
				var h = c.stateNode;
				c.memoizedState !== null
					? h._visibility & 2
						? hs(i, c, r, o, n)
						: Dl(i, c)
					: ((h._visibility |= 2), hs(i, c, r, o, n)),
					n && u & 2048 && uu(c.alternate, c);
				break;
			}
			case 24:
				hs(i, c, r, o, n), n && u & 2048 && du(c.alternate, c);
				break;
			default:
				hs(i, c, r, o, n);
		}
		t = t.sibling;
	}
}
function Dl(e, t) {
	if (t.subtreeFlags & 10256)
		for (t = t.child; t !== null; ) {
			var a = e,
				s = t,
				n = s.flags;
			switch (s.tag) {
				case 22:
					Dl(a, s), n & 2048 && uu(s.alternate, s);
					break;
				case 24:
					Dl(a, s), n & 2048 && du(s.alternate, s);
					break;
				default:
					Dl(a, s);
			}
			t = t.sibling;
		}
}
var vl = 8192;
function ds(e, t, a) {
	if (e.subtreeFlags & vl)
		for (e = e.child; e !== null; ) Kh(e, t, a), (e = e.sibling);
}
function Kh(e, t, a) {
	switch (e.tag) {
		case 26:
			ds(e, t, a),
				e.flags & vl &&
					e.memoizedState !== null &&
					ay(a, Tt, e.memoizedState, e.memoizedProps);
			break;
		case 5:
			ds(e, t, a);
			break;
		case 3:
		case 4: {
			var s = Tt;
			(Tt = _i(e.stateNode.containerInfo)), ds(e, t, a), (Tt = s);
			break;
		}
		case 22:
			e.memoizedState === null &&
				((s = e.alternate),
				s !== null && s.memoizedState !== null
					? ((s = vl), (vl = 16777216), ds(e, t, a), (vl = s))
					: ds(e, t, a));
			break;
		default:
			ds(e, t, a);
	}
}
function Jh(e) {
	var t = e.alternate;
	if (t !== null && ((e = t.child), e !== null)) {
		t.child = null;
		do (t = e.sibling), (e.sibling = null), (e = t);
		while (e !== null);
	}
}
function fl(e) {
	var t = e.deletions;
	if (e.flags & 16) {
		if (t !== null)
			for (var a = 0; a < t.length; a++) {
				var s = t[a];
				(De = s), Wh(s, e);
			}
		Jh(e);
	}
	if (e.subtreeFlags & 10256)
		for (e = e.child; e !== null; ) Fh(e), (e = e.sibling);
}
function Fh(e) {
	switch (e.tag) {
		case 0:
		case 11:
		case 15:
			fl(e), e.flags & 2048 && ka(9, e, e.return);
			break;
		case 3:
			fl(e);
			break;
		case 12:
			fl(e);
			break;
		case 22: {
			var t = e.stateNode;
			e.memoizedState !== null &&
			t._visibility & 2 &&
			(e.return === null || e.return.tag !== 13)
				? ((t._visibility &= -3), $n(e))
				: fl(e);
			break;
		}
		default:
			fl(e);
	}
}
function $n(e) {
	var t = e.deletions;
	if (e.flags & 16) {
		if (t !== null)
			for (var a = 0; a < t.length; a++) {
				var s = t[a];
				(De = s), Wh(s, e);
			}
		Jh(e);
	}
	for (e = e.child; e !== null; ) {
		switch (((t = e), t.tag)) {
			case 0:
			case 11:
			case 15:
				ka(8, t, t.return), $n(t);
				break;
			case 22:
				(a = t.stateNode), a._visibility & 2 && ((a._visibility &= -3), $n(t));
				break;
			default:
				$n(t);
		}
		e = e.sibling;
	}
}
function Wh(e, t) {
	for (; De !== null; ) {
		var a = De;
		switch (a.tag) {
			case 0:
			case 11:
			case 15:
				ka(8, a, t);
				break;
			case 23:
			case 22:
				if (a.memoizedState !== null && a.memoizedState.cachePool !== null) {
					var s = a.memoizedState.cachePool.pool;
					s != null && s.refCount++;
				}
				break;
			case 24:
				sn(a.memoizedState.cache);
		}
		if (((s = a.child), s !== null)) (s.return = a), (De = s);
		else
			for (a = e; De !== null; ) {
				s = De;
				var n = s.sibling,
					i = s.return;
				if ((Yh(s), s === a)) {
					De = null;
					break;
				}
				if (n !== null) {
					(n.return = i), (De = n);
					break;
				}
				De = i;
			}
	}
}
var gb = {
		getCacheForType: (e) => {
			var t = qe(Te),
				a = t.data.get(e);
			return a === void 0 && ((a = e()), t.data.set(e, a)), a;
		},
		cacheSignal: () => qe(Te).controller.signal,
	},
	bb = typeof WeakMap == "function" ? WeakMap : Map,
	ee = 0,
	oe = null,
	F = null,
	W = 0,
	se = 0,
	et = null,
	Na = !1,
	Ws = !1,
	fu = !1,
	ia = 0,
	je = 0,
	Ba = 0,
	Wa = 0,
	mu = 0,
	st = 0,
	Ys = 0,
	Ml = null,
	Je = null,
	Wr = !1,
	Ji = 0,
	Ph = 0,
	ji = 1 / 0,
	Ni = null,
	Aa = null,
	Re = 0,
	Ra = null,
	Gs = null,
	ta = 0,
	Pr = 0,
	Ir = null,
	Ih = null,
	zl = 0,
	eo = null;
function ct() {
	return ee & 2 && W !== 0 ? W & -W : G.T !== null ? pu() : rm();
}
function ep() {
	if (st === 0)
		if (!(W & 536870912) || I) {
			var e = yn;
			(yn <<= 1), !(yn & 3932160) && (yn = 262144), (st = e);
		} else st = 536870912;
	return (e = ot.current), e !== null && (e.flags |= 32), st;
}
function Fe(e, t, a) {
	((e === oe && (se === 2 || se === 9)) || e.cancelPendingCommit !== null) &&
		(Vs(e, 0), Sa(e, W, st, !1)),
		en(e, a),
		(!(ee & 2) || e !== oe) &&
			(e === oe && (!(ee & 2) && (Wa |= a), je === 4 && Sa(e, W, st, !1)),
			Yt(e));
}
function tp(e, t, a) {
	if (ee & 6) throw Error(A(327));
	var s = (!a && (t & 127) === 0 && (t & e.expiredLanes) === 0) || Il(e, t),
		n = s ? jb(e, t) : Wc(e, t, !0),
		i = s;
	do {
		if (n === 0) {
			Ws && !s && Sa(e, t, 0, !1);
			break;
		} else {
			if (((a = e.current.alternate), i && !yb(a))) {
				(n = Wc(e, t, !1)), (i = !1);
				continue;
			}
			if (n === 2) {
				if (((i = t), e.errorRecoveryDisabledLanes & i)) var c = 0;
				else
					(c = e.pendingLanes & -536870913),
						(c = c !== 0 ? c : c & 536870912 ? 536870912 : 0);
				if (c !== 0) {
					t = c;
					e: {
						var r = e;
						n = Ml;
						var o = r.current.memoizedState.isDehydrated;
						if ((o && (Vs(r, c).flags |= 256), (c = Wc(r, c, !1)), c !== 2)) {
							if (fu && !o) {
								(r.errorRecoveryDisabledLanes |= i), (Wa |= i), (n = 4);
								break e;
							}
							(i = Je),
								(Je = n),
								i !== null && (Je === null ? (Je = i) : Je.push.apply(Je, i));
						}
						n = c;
					}
					if (((i = !1), n !== 2)) continue;
				}
			}
			if (n === 1) {
				Vs(e, 0), Sa(e, t, 0, !0);
				break;
			}
			e: {
				switch (((s = e), (i = n), i)) {
					case 0:
					case 1:
						throw Error(A(345));
					case 4:
						if ((t & 4194048) !== t) break;
					case 6:
						Sa(s, t, st, !Na);
						break e;
					case 2:
						Je = null;
						break;
					case 3:
					case 5:
						break;
					default:
						throw Error(A(329));
				}
				if ((t & 62914560) === t && ((n = Ji + 300 - lt()), 10 < n)) {
					if ((Sa(s, t, st, !Na), Bi(s, 0, !0) !== 0)) break e;
					(ta = t),
						(s.timeoutHandle = jp(
							kd.bind(
								null,
								s,
								a,
								Je,
								Ni,
								Wr,
								t,
								st,
								Wa,
								Ys,
								Na,
								i,
								"Throttled",
								-0,
								0,
							),
							n,
						));
					break e;
				}
				kd(s, a, Je, Ni, Wr, t, st, Wa, Ys, Na, i, null, -0, 0);
			}
		}
		break;
	} while (!0);
	Yt(e);
}
function kd(e, t, a, s, n, i, c, r, o, u, h, m, x, g) {
	if (
		((e.timeoutHandle = -1),
		(m = t.subtreeFlags),
		m & 8192 || (m & 16785408) === 16785408)
	) {
		(m = {
			stylesheets: null,
			count: 0,
			imgCount: 0,
			imgBytes: 0,
			suspenseyImages: [],
			waitingForImages: !0,
			waitingForViewTransition: !1,
			unsuspend: Wt,
		}),
			Kh(t, i, m);
		var N =
			(i & 62914560) === i ? Ji - lt() : (i & 4194048) === i ? Ph - lt() : 0;
		if (((N = sy(m, N)), N !== null)) {
			(ta = i),
				(e.cancelPendingCommit = N(
					qd.bind(null, e, t, i, a, s, n, c, r, o, h, m, null, x, g),
				)),
				Sa(e, i, c, !u);
			return;
		}
	}
	qd(e, t, i, a, s, n, c, r, o);
}
function yb(e) {
	for (var t = e; ; ) {
		var a = t.tag;
		if (
			(a === 0 || a === 11 || a === 15) &&
			t.flags & 16384 &&
			((a = t.updateQueue), a !== null && ((a = a.stores), a !== null))
		)
			for (var s = 0; s < a.length; s++) {
				var n = a[s],
					i = n.getSnapshot;
				n = n.value;
				try {
					if (!rt(i(), n)) return !1;
				} catch {
					return !1;
				}
			}
		if (((a = t.child), t.subtreeFlags & 16384 && a !== null))
			(a.return = t), (t = a);
		else {
			if (t === e) break;
			for (; t.sibling === null; ) {
				if (t.return === null || t.return === e) return !0;
				t = t.return;
			}
			(t.sibling.return = t.return), (t = t.sibling);
		}
	}
	return !0;
}
function Sa(e, t, a, s) {
	(t &= ~mu),
		(t &= ~Wa),
		(e.suspendedLanes |= t),
		(e.pingedLanes &= ~t),
		s && (e.warmLanes |= t),
		(s = e.expirationTimes);
	for (var n = t; 0 < n; ) {
		var i = 31 - it(n),
			c = 1 << i;
		(s[i] = -1), (n &= ~c);
	}
	a !== 0 && nm(e, a, t);
}
function Fi() {
	return ee & 6 ? !0 : (cn(0), !1);
}
function hu() {
	if (F !== null) {
		if (se === 0) var e = F.return;
		else (e = F), (Pt = cs = null), Io(e), (Ds = null), (Gl = 0), (e = F);
		for (; e !== null; ) zh(e.alternate, e), (e = e.return);
		F = null;
	}
}
function Vs(e, t) {
	var a = e.timeoutHandle;
	a !== -1 && ((e.timeoutHandle = -1), qb(a)),
		(a = e.cancelPendingCommit),
		a !== null && ((e.cancelPendingCommit = null), a()),
		(ta = 0),
		hu(),
		(oe = e),
		(F = a = It(e.current, null)),
		(W = t),
		(se = 0),
		(et = null),
		(Na = !1),
		(Ws = Il(e, t)),
		(fu = !1),
		(Ys = st = mu = Wa = Ba = je = 0),
		(Je = Ml = null),
		(Wr = !1),
		t & 8 && (t |= t & 32);
	var s = e.entangledLanes;
	if (s !== 0)
		for (e = e.entanglements, s &= t; 0 < s; ) {
			var n = 31 - it(s),
				i = 1 << n;
			(t |= e[n]), (s &= ~i);
		}
	return (ia = t), Gi(), a;
}
function ap(e, t) {
	($ = null),
		(G.H = Ql),
		t === Fs || t === Qi
			? ((t = pd()), (se = 3))
			: t === Zo
				? ((t = pd()), (se = 4))
				: (se =
						t === ru
							? 8
							: t !== null &&
									typeof t == "object" &&
									typeof t.then == "function"
								? 6
								: 1),
		(et = t),
		F === null && ((je = 1), bi(e, vt(t, e.current)));
}
function sp() {
	var e = ot.current;
	return e === null
		? !0
		: (W & 4194048) === W
			? Nt === null
			: (W & 62914560) === W || W & 536870912
				? e === Nt
				: !1;
}
function lp() {
	var e = G.H;
	return (G.H = Ql), e === null ? Ql : e;
}
function np() {
	var e = G.A;
	return (G.A = gb), e;
}
function Si() {
	(je = 4),
		Na || ((W & 4194048) !== W && ot.current !== null) || (Ws = !0),
		(!(Ba & 134217727) && !(Wa & 134217727)) ||
			oe === null ||
			Sa(oe, W, st, !1);
}
function Wc(e, t, a) {
	var s = ee;
	ee |= 2;
	var n = lp(),
		i = np();
	(oe !== e || W !== t) && ((Ni = null), Vs(e, t)), (t = !1);
	var c = je;
	e: do
		try {
			if (se !== 0 && F !== null) {
				var r = F,
					o = et;
				switch (se) {
					case 8:
						hu(), (c = 6);
						break e;
					case 3:
					case 2:
					case 9:
					case 6: {
						ot.current === null && (t = !0);
						var u = se;
						if (((se = 0), (et = null), Ts(e, r, o, u), a && Ws)) {
							c = 0;
							break e;
						}
						break;
					}
					default:
						(u = se), (se = 0), (et = null), Ts(e, r, o, u);
				}
			}
			vb(), (c = je);
			break;
		} catch (h) {
			ap(e, h);
		}
	while (!0);
	return (
		t && e.shellSuspendCounter++,
		(Pt = cs = null),
		(ee = s),
		(G.H = n),
		(G.A = i),
		F === null && ((oe = null), (W = 0), Gi()),
		c
	);
}
function vb() {
	for (; F !== null; ) ip(F);
}
function jb(e, t) {
	var a = ee;
	ee |= 2;
	var s = lp(),
		n = np();
	oe !== e || W !== t
		? ((Ni = null), (ji = lt() + 500), Vs(e, t))
		: (Ws = Il(e, t));
	e: do
		try {
			if (se !== 0 && F !== null) {
				t = F;
				var i = et;
				t: switch (se) {
					case 1:
						(se = 0), (et = null), Ts(e, t, i, 1);
						break;
					case 2:
					case 9:
						if (hd(i)) {
							(se = 0), (et = null), Bd(t);
							break;
						}
						(t = () => {
							(se !== 2 && se !== 9) || oe !== e || (se = 7), Yt(e);
						}),
							i.then(t, t);
						break e;
					case 3:
						se = 7;
						break e;
					case 4:
						se = 5;
						break e;
					case 7:
						hd(i)
							? ((se = 0), (et = null), Bd(t))
							: ((se = 0), (et = null), Ts(e, t, i, 7));
						break;
					case 5: {
						var c = null;
						switch (F.tag) {
							case 26:
								c = F.memoizedState;
							case 5:
							case 27: {
								var r = F;
								if (c ? Cp(c) : r.stateNode.complete) {
									(se = 0), (et = null);
									var o = r.sibling;
									if (o !== null) F = o;
									else {
										var u = r.return;
										u !== null ? ((F = u), Wi(u)) : (F = null);
									}
									break t;
								}
							}
						}
						(se = 0), (et = null), Ts(e, t, i, 5);
						break;
					}
					case 6:
						(se = 0), (et = null), Ts(e, t, i, 6);
						break;
					case 8:
						hu(), (je = 6);
						break e;
					default:
						throw Error(A(462));
				}
			}
			Nb();
			break;
		} catch (h) {
			ap(e, h);
		}
	while (!0);
	return (
		(Pt = cs = null),
		(G.H = s),
		(G.A = n),
		(ee = a),
		F !== null ? 0 : ((oe = null), (W = 0), Gi(), je)
	);
}
function Nb() {
	for (; F !== null && !Xx(); ) ip(F);
}
function ip(e) {
	var t = Mh(e.alternate, e, ia);
	(e.memoizedProps = e.pendingProps), t === null ? Wi(e) : (F = t);
}
function Bd(e) {
	var t = e,
		a = t.alternate;
	switch (t.tag) {
		case 15:
		case 0:
			t = Od(a, t, t.pendingProps, t.type, void 0, W);
			break;
		case 11:
			t = Od(a, t, t.pendingProps, t.type.render, t.ref, W);
			break;
		case 5:
			Io(t);
		default:
			zh(a, t), (t = F = zm(t, ia)), (t = Mh(a, t, ia));
	}
	(e.memoizedProps = e.pendingProps), t === null ? Wi(e) : (F = t);
}
function Ts(e, t, a, s) {
	(Pt = cs = null), Io(t), (Ds = null), (Gl = 0);
	var n = t.return;
	try {
		if (ub(e, n, t, a, W)) {
			(je = 1), bi(e, vt(a, e.current)), (F = null);
			return;
		}
	} catch (i) {
		if (n !== null) throw ((F = n), i);
		(je = 1), bi(e, vt(a, e.current)), (F = null);
		return;
	}
	t.flags & 32768
		? (I || s === 1
				? (e = !0)
				: Ws || W & 536870912
					? (e = !1)
					: ((Na = e = !0),
						(s === 2 || s === 9 || s === 3 || s === 6) &&
							((s = ot.current),
							s !== null && s.tag === 13 && (s.flags |= 16384))),
			cp(t, e))
		: Wi(t);
}
function Wi(e) {
	var t = e;
	do {
		if (t.flags & 32768) {
			cp(t, Na);
			return;
		}
		e = t.return;
		var a = mb(t.alternate, t, ia);
		if (a !== null) {
			F = a;
			return;
		}
		if (((t = t.sibling), t !== null)) {
			F = t;
			return;
		}
		F = t = e;
	} while (t !== null);
	je === 0 && (je = 5);
}
function cp(e, t) {
	do {
		var a = hb(e.alternate, e);
		if (a !== null) {
			(a.flags &= 32767), (F = a);
			return;
		}
		if (
			((a = e.return),
			a !== null &&
				((a.flags |= 32768), (a.subtreeFlags = 0), (a.deletions = null)),
			!t && ((e = e.sibling), e !== null))
		) {
			F = e;
			return;
		}
		F = e = a;
	} while (e !== null);
	(je = 6), (F = null);
}
function qd(e, t, a, s, n, i, c, r, o) {
	e.cancelPendingCommit = null;
	do Pi();
	while (Re !== 0);
	if (ee & 6) throw Error(A(327));
	if (t !== null) {
		if (t === e.current) throw Error(A(177));
		if (
			((i = t.lanes | t.childLanes),
			(i |= qo),
			tg(e, a, i, c, r, o),
			e === oe && ((F = oe = null), (W = 0)),
			(Gs = t),
			(Ra = e),
			(ta = a),
			(Pr = i),
			(Ir = n),
			(Ih = s),
			t.subtreeFlags & 10256 || t.flags & 10256
				? ((e.callbackNode = null),
					(e.callbackPriority = 0),
					Cb(ci, () => (fp(), null)))
				: ((e.callbackNode = null), (e.callbackPriority = 0)),
			(s = (t.flags & 13878) !== 0),
			t.subtreeFlags & 13878 || s)
		) {
			(s = G.T), (G.T = null), (n = te.p), (te.p = 2), (c = ee), (ee |= 4);
			try {
				pb(e, t, a);
			} finally {
				(ee = c), (te.p = n), (G.T = s);
			}
		}
		(Re = 1), rp(), op(), up();
	}
}
function rp() {
	if (Re === 1) {
		Re = 0;
		var e = Ra,
			t = Gs,
			a = (t.flags & 13878) !== 0;
		if (t.subtreeFlags & 13878 || a) {
			(a = G.T), (G.T = null);
			var s = te.p;
			te.p = 2;
			var n = ee;
			ee |= 4;
			try {
				Xh(t, e);
				var i = lo,
					c = Cm(e.containerInfo),
					r = i.focusedElem,
					o = i.selectionRange;
				if (
					c !== r &&
					r &&
					r.ownerDocument &&
					Em(r.ownerDocument.documentElement, r)
				) {
					if (o !== null && Bo(r)) {
						var u = o.start,
							h = o.end;
						if ((h === void 0 && (h = u), "selectionStart" in r))
							(r.selectionStart = u),
								(r.selectionEnd = Math.min(h, r.value.length));
						else {
							var m = r.ownerDocument || document,
								x = (m && m.defaultView) || window;
							if (x.getSelection) {
								var g = x.getSelection(),
									N = r.textContent.length,
									E = Math.min(o.start, N),
									j = o.end === void 0 ? E : Math.min(o.end, N);
								!g.extend && E > j && ((c = j), (j = E), (E = c));
								var d = cd(r, E),
									p = cd(r, j);
								if (
									d &&
									p &&
									(g.rangeCount !== 1 ||
										g.anchorNode !== d.node ||
										g.anchorOffset !== d.offset ||
										g.focusNode !== p.node ||
										g.focusOffset !== p.offset)
								) {
									var b = m.createRange();
									b.setStart(d.node, d.offset),
										g.removeAllRanges(),
										E > j
											? (g.addRange(b), g.extend(p.node, p.offset))
											: (b.setEnd(p.node, p.offset), g.addRange(b));
								}
							}
						}
					}
					for (m = [], g = r; (g = g.parentNode); )
						g.nodeType === 1 &&
							m.push({ element: g, left: g.scrollLeft, top: g.scrollTop });
					for (
						typeof r.focus == "function" && r.focus(), r = 0;
						r < m.length;
						r++
					) {
						var v = m[r];
						(v.element.scrollLeft = v.left), (v.element.scrollTop = v.top);
					}
				}
				(Oi = !!so), (lo = so = null);
			} finally {
				(ee = n), (te.p = s), (G.T = a);
			}
		}
		(e.current = t), (Re = 2);
	}
}
function op() {
	if (Re === 2) {
		Re = 0;
		var e = Ra,
			t = Gs,
			a = (t.flags & 8772) !== 0;
		if (t.subtreeFlags & 8772 || a) {
			(a = G.T), (G.T = null);
			var s = te.p;
			te.p = 2;
			var n = ee;
			ee |= 4;
			try {
				Hh(e, t.alternate, t);
			} finally {
				(ee = n), (te.p = s), (G.T = a);
			}
		}
		Re = 3;
	}
}
function up() {
	if (Re === 4 || Re === 3) {
		(Re = 0), Zx();
		var e = Ra,
			t = Gs,
			a = ta,
			s = Ih;
		t.subtreeFlags & 10256 || t.flags & 10256
			? (Re = 5)
			: ((Re = 0), (Gs = Ra = null), dp(e, e.pendingLanes));
		var n = e.pendingLanes;
		if (
			(n === 0 && (Aa = null),
			Oo(a),
			(t = t.stateNode),
			nt && typeof nt.onCommitFiberRoot == "function")
		)
			try {
				nt.onCommitFiberRoot(Pl, t, void 0, (t.current.flags & 128) === 128);
			} catch {}
		if (s !== null) {
			(t = G.T), (n = te.p), (te.p = 2), (G.T = null);
			try {
				for (var i = e.onRecoverableError, c = 0; c < s.length; c++) {
					var r = s[c];
					i(r.value, { componentStack: r.stack });
				}
			} finally {
				(G.T = t), (te.p = n);
			}
		}
		ta & 3 && Pi(),
			Yt(e),
			(n = e.pendingLanes),
			a & 261930 && n & 42
				? e === eo
					? zl++
					: ((zl = 0), (eo = e))
				: (zl = 0),
			cn(0);
	}
}
function dp(e, t) {
	(e.pooledCacheLanes &= t) === 0 &&
		((t = e.pooledCache), t != null && ((e.pooledCache = null), sn(t)));
}
function Pi() {
	return rp(), op(), up(), fp();
}
function fp() {
	if (Re !== 5) return !1;
	var e = Ra,
		t = Pr;
	Pr = 0;
	var a = Oo(ta),
		s = G.T,
		n = te.p;
	try {
		(te.p = 32 > a ? 32 : a), (G.T = null), (a = Ir), (Ir = null);
		var i = Ra,
			c = ta;
		if (((Re = 0), (Gs = Ra = null), (ta = 0), ee & 6)) throw Error(A(331));
		var r = ee;
		if (
			((ee |= 4),
			Fh(i.current),
			$h(i, i.current, c, a),
			(ee = r),
			cn(0, !1),
			nt && typeof nt.onPostCommitFiberRoot == "function")
		)
			try {
				nt.onPostCommitFiberRoot(Pl, i);
			} catch {}
		return !0;
	} finally {
		(te.p = n), (G.T = s), dp(e, t);
	}
}
function Hd(e, t, a) {
	(t = vt(a, t)),
		(t = $r(e.stateNode, t, 2)),
		(e = _a(e, t, 2)),
		e !== null && (en(e, 2), Yt(e));
}
function le(e, t, a) {
	if (e.tag === 3) Hd(e, e, a);
	else
		for (; t !== null; ) {
			if (t.tag === 3) {
				Hd(t, e, a);
				break;
			} else if (t.tag === 1) {
				var s = t.stateNode;
				if (
					typeof t.type.getDerivedStateFromError == "function" ||
					(typeof s.componentDidCatch == "function" &&
						(Aa === null || !Aa.has(s)))
				) {
					(e = vt(a, e)),
						(a = Th(2)),
						(s = _a(t, a, 2)),
						s !== null && (_h(a, s, t, e), en(s, 2), Yt(s));
					break;
				}
			}
			t = t.return;
		}
}
function Pc(e, t, a) {
	var s = e.pingCache;
	if (s === null) {
		s = e.pingCache = new bb();
		var n = new Set();
		s.set(t, n);
	} else (n = s.get(t)), n === void 0 && ((n = new Set()), s.set(t, n));
	n.has(a) || ((fu = !0), n.add(a), (e = Sb.bind(null, e, t, a)), t.then(e, e));
}
function Sb(e, t, a) {
	var s = e.pingCache;
	s !== null && s.delete(t),
		(e.pingedLanes |= e.suspendedLanes & a),
		(e.warmLanes &= ~a),
		oe === e &&
			(W & a) === a &&
			(je === 4 || (je === 3 && (W & 62914560) === W && 300 > lt() - Ji)
				? !(ee & 2) && Vs(e, 0)
				: (mu |= a),
			Ys === W && (Ys = 0)),
		Yt(e);
}
function mp(e, t) {
	t === 0 && (t = lm()), (e = is(e, t)), e !== null && (en(e, t), Yt(e));
}
function wb(e) {
	var t = e.memoizedState,
		a = 0;
	t !== null && (a = t.retryLane), mp(e, a);
}
function Eb(e, t) {
	var a = 0;
	switch (e.tag) {
		case 31:
		case 13: {
			var s = e.stateNode,
				n = e.memoizedState;
			n !== null && (a = n.retryLane);
			break;
		}
		case 19:
			s = e.stateNode;
			break;
		case 22:
			s = e.stateNode._retryCache;
			break;
		default:
			throw Error(A(314));
	}
	s !== null && s.delete(t), mp(e, a);
}
function Cb(e, t) {
	return Ao(e, t);
}
var wi = null,
	ps = null,
	to = !1,
	Ei = !1,
	Ic = !1,
	wa = 0;
function Yt(e) {
	e !== ps &&
		e.next === null &&
		(ps === null ? (wi = ps = e) : (ps = ps.next = e)),
		(Ei = !0),
		to || ((to = !0), _b());
}
function cn(e, t) {
	if (!Ic && Ei) {
		Ic = !0;
		do
			for (var a = !1, s = wi; s !== null; ) {
				if (e !== 0) {
					var n = s.pendingLanes;
					if (n === 0) var i = 0;
					else {
						var c = s.suspendedLanes,
							r = s.pingedLanes;
						(i = (1 << (31 - it(42 | e) + 1)) - 1),
							(i &= n & ~(c & ~r)),
							(i = i & 201326741 ? (i & 201326741) | 1 : i ? i | 2 : 0);
					}
					i !== 0 && ((a = !0), Yd(s, i));
				} else
					(i = W),
						(i = Bi(
							s,
							s === oe ? i : 0,
							s.cancelPendingCommit !== null || s.timeoutHandle !== -1,
						)),
						!(i & 3) || Il(s, i) || ((a = !0), Yd(s, i));
				s = s.next;
			}
		while (a);
		Ic = !1;
	}
}
function Tb() {
	hp();
}
function hp() {
	Ei = to = !1;
	var e = 0;
	wa !== 0 && Bb() && (e = wa);
	for (var t = lt(), a = null, s = wi; s !== null; ) {
		var n = s.next,
			i = pp(s, t);
		i === 0
			? ((s.next = null),
				a === null ? (wi = n) : (a.next = n),
				n === null && (ps = a))
			: ((a = s), (e !== 0 || i & 3) && (Ei = !0)),
			(s = n);
	}
	(Re !== 0 && Re !== 5) || cn(e), wa !== 0 && (wa = 0);
}
function pp(e, t) {
	for (
		var a = e.suspendedLanes,
			s = e.pingedLanes,
			n = e.expirationTimes,
			i = e.pendingLanes & -62914561;
		0 < i;
	) {
		var c = 31 - it(i),
			r = 1 << c,
			o = n[c];
		o === -1
			? (!(r & a) || r & s) && (n[c] = eg(r, t))
			: o <= t && (e.expiredLanes |= r),
			(i &= ~r);
	}
	if (
		((t = oe),
		(a = W),
		(a = Bi(
			e,
			e === t ? a : 0,
			e.cancelPendingCommit !== null || e.timeoutHandle !== -1,
		)),
		(s = e.callbackNode),
		a === 0 ||
			(e === t && (se === 2 || se === 9)) ||
			e.cancelPendingCommit !== null)
	)
		return (
			s !== null && s !== null && Tc(s),
			(e.callbackNode = null),
			(e.callbackPriority = 0)
		);
	if (!(a & 3) || Il(e, a)) {
		if (((t = a & -a), t === e.callbackPriority)) return t;
		switch ((s !== null && Tc(s), Oo(a))) {
			case 2:
			case 8:
				a = am;
				break;
			case 32:
				a = ci;
				break;
			case 268435456:
				a = sm;
				break;
			default:
				a = ci;
		}
		return (
			(s = xp.bind(null, e)),
			(a = Ao(a, s)),
			(e.callbackPriority = t),
			(e.callbackNode = a),
			t
		);
	}
	return (
		s !== null && s !== null && Tc(s),
		(e.callbackPriority = 2),
		(e.callbackNode = null),
		2
	);
}
function xp(e, t) {
	if (Re !== 0 && Re !== 5)
		return (e.callbackNode = null), (e.callbackPriority = 0), null;
	var a = e.callbackNode;
	if (Pi() && e.callbackNode !== a) return null;
	var s = W;
	return (
		(s = Bi(
			e,
			e === oe ? s : 0,
			e.cancelPendingCommit !== null || e.timeoutHandle !== -1,
		)),
		s === 0
			? null
			: (tp(e, s, t),
				pp(e, lt()),
				e.callbackNode != null && e.callbackNode === a
					? xp.bind(null, e)
					: null)
	);
}
function Yd(e, t) {
	if (Pi()) return null;
	tp(e, t, !0);
}
function _b() {
	Hb(() => {
		ee & 6 ? Ao(tm, Tb) : hp();
	});
}
function pu() {
	if (wa === 0) {
		var e = Bs;
		e === 0 && ((e = bn), (bn <<= 1), !(bn & 261888) && (bn = 256)), (wa = e);
	}
	return wa;
}
function Gd(e) {
	return e == null || typeof e == "symbol" || typeof e == "boolean"
		? null
		: typeof e == "function"
			? e
			: Bn("" + e);
}
function Vd(e, t) {
	var a = t.ownerDocument.createElement("input");
	return (
		(a.name = t.name),
		(a.value = t.value),
		e.id && a.setAttribute("form", e.id),
		t.parentNode.insertBefore(a, t),
		(e = new FormData(e)),
		a.parentNode.removeChild(a),
		e
	);
}
function Ab(e, t, a, s, n) {
	if (t === "submit" && a && a.stateNode === n) {
		var i = Gd((n[We] || null).action),
			c = s.submitter;
		c &&
			((t = (t = c[We] || null)
				? Gd(t.formAction)
				: c.getAttribute("formAction")),
			t !== null && ((i = t), (c = null)));
		var r = new qi("action", "action", null, s, n);
		e.push({
			event: r,
			listeners: [
				{
					instance: null,
					listener: () => {
						if (s.defaultPrevented) {
							if (wa !== 0) {
								var o = c ? Vd(n, c) : new FormData(n);
								Xr(
									a,
									{ pending: !0, data: o, method: n.method, action: i },
									null,
									o,
								);
							}
						} else
							typeof i == "function" &&
								(r.preventDefault(),
								(o = c ? Vd(n, c) : new FormData(n)),
								Xr(
									a,
									{ pending: !0, data: o, method: n.method, action: i },
									i,
									o,
								));
					},
					currentTarget: n,
				},
			],
		});
	}
}
for (var er = 0; er < Mr.length; er++) {
	var tr = Mr[er],
		Rb = tr.toLowerCase(),
		Ob = tr[0].toUpperCase() + tr.slice(1);
	Rt(Rb, "on" + Ob);
}
Rt(_m, "onAnimationEnd");
Rt(Am, "onAnimationIteration");
Rt(Rm, "onAnimationStart");
Rt("dblclick", "onDoubleClick");
Rt("focusin", "onFocus");
Rt("focusout", "onBlur");
Rt($g, "onTransitionRun");
Rt(Kg, "onTransitionStart");
Rt(Jg, "onTransitionCancel");
Rt(Om, "onTransitionEnd");
Ls("onMouseEnter", ["mouseout", "mouseover"]);
Ls("onMouseLeave", ["mouseout", "mouseover"]);
Ls("onPointerEnter", ["pointerout", "pointerover"]);
Ls("onPointerLeave", ["pointerout", "pointerover"]);
ss(
	"onChange",
	"change click focusin focusout input keydown keyup selectionchange".split(
		" ",
	),
);
ss(
	"onSelect",
	"focusout contextmenu dragend focusin keydown keyup mousedown mouseup selectionchange".split(
		" ",
	),
);
ss("onBeforeInput", ["compositionend", "keypress", "textInput", "paste"]);
ss(
	"onCompositionEnd",
	"compositionend focusout keydown keypress keyup mousedown".split(" "),
);
ss(
	"onCompositionStart",
	"compositionstart focusout keydown keypress keyup mousedown".split(" "),
);
ss(
	"onCompositionUpdate",
	"compositionupdate focusout keydown keypress keyup mousedown".split(" "),
);
var Xl =
		"abort canplay canplaythrough durationchange emptied encrypted ended error loadeddata loadedmetadata loadstart pause play playing progress ratechange resize seeked seeking stalled suspend timeupdate volumechange waiting".split(
			" ",
		),
	Db = new Set(
		"beforetoggle cancel close invalid load scroll scrollend toggle"
			.split(" ")
			.concat(Xl),
	);
function gp(e, t) {
	t = (t & 4) !== 0;
	for (var a = 0; a < e.length; a++) {
		var s = e[a],
			n = s.event;
		s = s.listeners;
		e: {
			var i = void 0;
			if (t)
				for (var c = s.length - 1; 0 <= c; c--) {
					var r = s[c],
						o = r.instance,
						u = r.currentTarget;
					if (((r = r.listener), o !== i && n.isPropagationStopped())) break e;
					(i = r), (n.currentTarget = u);
					try {
						i(n);
					} catch (h) {
						oi(h);
					}
					(n.currentTarget = null), (i = o);
				}
			else
				for (c = 0; c < s.length; c++) {
					if (
						((r = s[c]),
						(o = r.instance),
						(u = r.currentTarget),
						(r = r.listener),
						o !== i && n.isPropagationStopped())
					)
						break e;
					(i = r), (n.currentTarget = u);
					try {
						i(n);
					} catch (h) {
						oi(h);
					}
					(n.currentTarget = null), (i = o);
				}
		}
	}
}
function J(e, t) {
	var a = t[Er];
	a === void 0 && (a = t[Er] = new Set());
	var s = e + "__bubble";
	a.has(s) || (bp(t, e, 2, !1), a.add(s));
}
function ar(e, t, a) {
	var s = 0;
	t && (s |= 4), bp(a, e, s, t);
}
var _n = "_reactListening" + Math.random().toString(36).slice(2);
function xu(e) {
	if (!e[_n]) {
		(e[_n] = !0),
			om.forEach((a) => {
				a !== "selectionchange" && (Db.has(a) || ar(a, !1, e), ar(a, !0, e));
			});
		var t = e.nodeType === 9 ? e : e.ownerDocument;
		t === null || t[_n] || ((t[_n] = !0), ar("selectionchange", !1, t));
	}
}
function bp(e, t, a, s) {
	switch (Op(t)) {
		case 2: {
			var n = iy;
			break;
		}
		case 8:
			n = cy;
			break;
		default:
			n = vu;
	}
	(a = n.bind(null, t, a, e)),
		(n = void 0),
		!Rr ||
			(t !== "touchstart" && t !== "touchmove" && t !== "wheel") ||
			(n = !0),
		s
			? n !== void 0
				? e.addEventListener(t, a, { capture: !0, passive: n })
				: e.addEventListener(t, a, !0)
			: n !== void 0
				? e.addEventListener(t, a, { passive: n })
				: e.addEventListener(t, a, !1);
}
function sr(e, t, a, s, n) {
	var i = s;
	if (!(t & 1) && !(t & 2) && s !== null)
		e: for (;;) {
			if (s === null) return;
			var c = s.tag;
			if (c === 3 || c === 4) {
				var r = s.stateNode.containerInfo;
				if (r === n) break;
				if (c === 4)
					for (c = s.return; c !== null; ) {
						var o = c.tag;
						if ((o === 3 || o === 4) && c.stateNode.containerInfo === n) return;
						c = c.return;
					}
				for (; r !== null; ) {
					if (((c = bs(r)), c === null)) return;
					if (((o = c.tag), o === 5 || o === 6 || o === 26 || o === 27)) {
						s = i = c;
						continue e;
					}
					r = r.parentNode;
				}
			}
			s = s.return;
		}
	gm(() => {
		var u = i,
			h = zo(a),
			m = [];
		e: {
			var x = Dm.get(e);
			if (x !== void 0) {
				var g = qi,
					N = e;
				switch (e) {
					case "keypress":
						if (Hn(a) === 0) break e;
					case "keydown":
					case "keyup":
						g = Eg;
						break;
					case "focusin":
						(N = "focus"), (g = Dc);
						break;
					case "focusout":
						(N = "blur"), (g = Dc);
						break;
					case "beforeblur":
					case "afterblur":
						g = Dc;
						break;
					case "click":
						if (a.button === 2) break e;
					case "auxclick":
					case "dblclick":
					case "mousedown":
					case "mousemove":
					case "mouseup":
					case "mouseout":
					case "mouseover":
					case "contextmenu":
						g = Wu;
						break;
					case "drag":
					case "dragend":
					case "dragenter":
					case "dragexit":
					case "dragleave":
					case "dragover":
					case "dragstart":
					case "drop":
						g = mg;
						break;
					case "touchcancel":
					case "touchend":
					case "touchmove":
					case "touchstart":
						g = _g;
						break;
					case _m:
					case Am:
					case Rm:
						g = xg;
						break;
					case Om:
						g = Rg;
						break;
					case "scroll":
					case "scrollend":
						g = dg;
						break;
					case "wheel":
						g = Dg;
						break;
					case "copy":
					case "cut":
					case "paste":
						g = bg;
						break;
					case "gotpointercapture":
					case "lostpointercapture":
					case "pointercancel":
					case "pointerdown":
					case "pointermove":
					case "pointerout":
					case "pointerover":
					case "pointerup":
						g = Iu;
						break;
					case "toggle":
					case "beforetoggle":
						g = zg;
				}
				var E = (t & 4) !== 0,
					j = !E && (e === "scroll" || e === "scrollend"),
					d = E ? (x !== null ? x + "Capture" : null) : x;
				E = [];
				for (var p = u, b; p !== null; ) {
					var v = p;
					if (
						((b = v.stateNode),
						(v = v.tag),
						(v !== 5 && v !== 26 && v !== 27) ||
							b === null ||
							d === null ||
							((v = kl(p, d)), v != null && E.push(Zl(p, v, b))),
						j)
					)
						break;
					p = p.return;
				}
				0 < E.length &&
					((x = new g(x, N, null, a, h)), m.push({ event: x, listeners: E }));
			}
		}
		if (!(t & 7)) {
			e: {
				if (
					((x = e === "mouseover" || e === "pointerover"),
					(g = e === "mouseout" || e === "pointerout"),
					x &&
						a !== Ar &&
						(N = a.relatedTarget || a.fromElement) &&
						(bs(N) || N[$s]))
				)
					break e;
				if (
					(g || x) &&
					((x =
						h.window === h
							? h
							: (x = h.ownerDocument)
								? x.defaultView || x.parentWindow
								: window),
					g
						? ((N = a.relatedTarget || a.toElement),
							(g = u),
							(N = N ? bs(N) : null),
							N !== null &&
								((j = Wl(N)),
								(E = N.tag),
								N !== j || (E !== 5 && E !== 27 && E !== 6)) &&
								(N = null))
						: ((g = null), (N = u)),
					g !== N)
				) {
					if (
						((E = Wu),
						(v = "onMouseLeave"),
						(d = "onMouseEnter"),
						(p = "mouse"),
						(e === "pointerout" || e === "pointerover") &&
							((E = Iu),
							(v = "onPointerLeave"),
							(d = "onPointerEnter"),
							(p = "pointer")),
						(j = g == null ? x : bl(g)),
						(b = N == null ? x : bl(N)),
						(x = new E(v, p + "leave", g, a, h)),
						(x.target = j),
						(x.relatedTarget = b),
						(v = null),
						bs(h) === u &&
							((E = new E(d, p + "enter", N, a, h)),
							(E.target = b),
							(E.relatedTarget = j),
							(v = E)),
						(j = v),
						g && N)
					)
						t: {
							for (E = Mb, d = g, p = N, b = 0, v = d; v; v = E(v)) b++;
							v = 0;
							for (var R = p; R; R = E(R)) v++;
							for (; 0 < b - v; ) (d = E(d)), b--;
							for (; 0 < v - b; ) (p = E(p)), v--;
							for (; b--; ) {
								if (d === p || (p !== null && d === p.alternate)) {
									E = d;
									break t;
								}
								(d = E(d)), (p = E(p));
							}
							E = null;
						}
					else E = null;
					g !== null && Qd(m, x, g, E, !1),
						N !== null && j !== null && Qd(m, j, N, E, !0);
				}
			}
			e: {
				if (
					((x = u ? bl(u) : window),
					(g = x.nodeName && x.nodeName.toLowerCase()),
					g === "select" || (g === "input" && x.type === "file"))
				)
					var T = sd;
				else if (ad(x))
					if (Sm) T = Qg;
					else {
						T = Gg;
						var D = Yg;
					}
				else
					(g = x.nodeName),
						!g ||
						g.toLowerCase() !== "input" ||
						(x.type !== "checkbox" && x.type !== "radio")
							? u && Mo(u.elementType) && (T = sd)
							: (T = Vg);
				if (T && (T = T(e, u))) {
					Nm(m, T, a, h);
					break e;
				}
				D && D(e, x, u),
					e === "focusout" &&
						u &&
						x.type === "number" &&
						u.memoizedProps.value != null &&
						_r(x, "number", x.value);
			}
			switch (((D = u ? bl(u) : window), e)) {
				case "focusin":
					(ad(D) || D.contentEditable === "true") &&
						((js = D), (Or = u), (El = null));
					break;
				case "focusout":
					El = Or = js = null;
					break;
				case "mousedown":
					Dr = !0;
					break;
				case "contextmenu":
				case "mouseup":
				case "dragend":
					(Dr = !1), rd(m, a, h);
					break;
				case "selectionchange":
					if (Zg) break;
				case "keydown":
				case "keyup":
					rd(m, a, h);
			}
			var L;
			if (ko)
				e: {
					switch (e) {
						case "compositionstart": {
							var S = "onCompositionStart";
							break e;
						}
						case "compositionend":
							S = "onCompositionEnd";
							break e;
						case "compositionupdate":
							S = "onCompositionUpdate";
							break e;
					}
					S = void 0;
				}
			else
				vs
					? vm(e, a) && (S = "onCompositionEnd")
					: e === "keydown" && a.keyCode === 229 && (S = "onCompositionStart");
			S &&
				(ym &&
					a.locale !== "ko" &&
					(vs || S !== "onCompositionStart"
						? S === "onCompositionEnd" && vs && (L = bm())
						: ((ja = h),
							(Uo = "value" in ja ? ja.value : ja.textContent),
							(vs = !0))),
				(D = Ci(u, S)),
				0 < D.length &&
					((S = new Pu(S, e, null, a, h)),
					m.push({ event: S, listeners: D }),
					L ? (S.data = L) : ((L = jm(a)), L !== null && (S.data = L)))),
				(L = Lg ? kg(e, a) : Bg(e, a)) &&
					((S = Ci(u, "onBeforeInput")),
					0 < S.length &&
						((D = new Pu("onBeforeInput", "beforeinput", null, a, h)),
						m.push({ event: D, listeners: S }),
						(D.data = L))),
				Ab(m, e, u, a, h);
		}
		gp(m, t);
	});
}
function Zl(e, t, a) {
	return { instance: e, listener: t, currentTarget: a };
}
function Ci(e, t) {
	for (var a = t + "Capture", s = []; e !== null; ) {
		var n = e,
			i = n.stateNode;
		if (
			((n = n.tag),
			(n !== 5 && n !== 26 && n !== 27) ||
				i === null ||
				((n = kl(e, a)),
				n != null && s.unshift(Zl(e, n, i)),
				(n = kl(e, t)),
				n != null && s.push(Zl(e, n, i))),
			e.tag === 3)
		)
			return s;
		e = e.return;
	}
	return [];
}
function Mb(e) {
	if (e === null) return null;
	do e = e.return;
	while (e && e.tag !== 5 && e.tag !== 27);
	return e || null;
}
function Qd(e, t, a, s, n) {
	for (var i = t._reactName, c = []; a !== null && a !== s; ) {
		var r = a,
			o = r.alternate,
			u = r.stateNode;
		if (((r = r.tag), o !== null && o === s)) break;
		(r !== 5 && r !== 26 && r !== 27) ||
			u === null ||
			((o = u),
			n
				? ((u = kl(a, i)), u != null && c.unshift(Zl(a, u, o)))
				: n || ((u = kl(a, i)), u != null && c.push(Zl(a, u, o)))),
			(a = a.return);
	}
	c.length !== 0 && e.push({ event: t, listeners: c });
}
var zb = /\r\n?/g,
	Ub = /\u0000|\uFFFD/g;
function Xd(e) {
	return (typeof e == "string" ? e : "" + e)
		.replace(
			zb,
			`
`,
		)
		.replace(Ub, "");
}
function yp(e, t) {
	return (t = Xd(t)), Xd(e) === t;
}
function ce(e, t, a, s, n, i) {
	switch (a) {
		case "children":
			typeof s == "string"
				? t === "body" || (t === "textarea" && s === "") || ks(e, s)
				: (typeof s == "number" || typeof s == "bigint") &&
					t !== "body" &&
					ks(e, "" + s);
			break;
		case "className":
			jn(e, "class", s);
			break;
		case "tabIndex":
			jn(e, "tabindex", s);
			break;
		case "dir":
		case "role":
		case "viewBox":
		case "width":
		case "height":
			jn(e, a, s);
			break;
		case "style":
			xm(e, s, i);
			break;
		case "data":
			if (t !== "object") {
				jn(e, "data", s);
				break;
			}
		case "src":
		case "href":
			if (s === "" && (t !== "a" || a !== "href")) {
				e.removeAttribute(a);
				break;
			}
			if (
				s == null ||
				typeof s == "function" ||
				typeof s == "symbol" ||
				typeof s == "boolean"
			) {
				e.removeAttribute(a);
				break;
			}
			(s = Bn("" + s)), e.setAttribute(a, s);
			break;
		case "action":
		case "formAction":
			if (typeof s == "function") {
				e.setAttribute(
					a,
					"javascript:throw new Error('A React form was unexpectedly submitted. If you called form.submit() manually, consider using form.requestSubmit() instead. If you\\'re trying to use event.stopPropagation() in a submit event handler, consider also calling event.preventDefault().')",
				);
				break;
			} else
				typeof i == "function" &&
					(a === "formAction"
						? (t !== "input" && ce(e, t, "name", n.name, n, null),
							ce(e, t, "formEncType", n.formEncType, n, null),
							ce(e, t, "formMethod", n.formMethod, n, null),
							ce(e, t, "formTarget", n.formTarget, n, null))
						: (ce(e, t, "encType", n.encType, n, null),
							ce(e, t, "method", n.method, n, null),
							ce(e, t, "target", n.target, n, null)));
			if (s == null || typeof s == "symbol" || typeof s == "boolean") {
				e.removeAttribute(a);
				break;
			}
			(s = Bn("" + s)), e.setAttribute(a, s);
			break;
		case "onClick":
			s != null && (e.onclick = Wt);
			break;
		case "onScroll":
			s != null && J("scroll", e);
			break;
		case "onScrollEnd":
			s != null && J("scrollend", e);
			break;
		case "dangerouslySetInnerHTML":
			if (s != null) {
				if (typeof s != "object" || !("__html" in s)) throw Error(A(61));
				if (((a = s.__html), a != null)) {
					if (n.children != null) throw Error(A(60));
					e.innerHTML = a;
				}
			}
			break;
		case "multiple":
			e.multiple = s && typeof s != "function" && typeof s != "symbol";
			break;
		case "muted":
			e.muted = s && typeof s != "function" && typeof s != "symbol";
			break;
		case "suppressContentEditableWarning":
		case "suppressHydrationWarning":
		case "defaultValue":
		case "defaultChecked":
		case "innerHTML":
		case "ref":
			break;
		case "autoFocus":
			break;
		case "xlinkHref":
			if (
				s == null ||
				typeof s == "function" ||
				typeof s == "boolean" ||
				typeof s == "symbol"
			) {
				e.removeAttribute("xlink:href");
				break;
			}
			(a = Bn("" + s)),
				e.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", a);
			break;
		case "contentEditable":
		case "spellCheck":
		case "draggable":
		case "value":
		case "autoReverse":
		case "externalResourcesRequired":
		case "focusable":
		case "preserveAlpha":
			s != null && typeof s != "function" && typeof s != "symbol"
				? e.setAttribute(a, "" + s)
				: e.removeAttribute(a);
			break;
		case "inert":
		case "allowFullScreen":
		case "async":
		case "autoPlay":
		case "controls":
		case "default":
		case "defer":
		case "disabled":
		case "disablePictureInPicture":
		case "disableRemotePlayback":
		case "formNoValidate":
		case "hidden":
		case "loop":
		case "noModule":
		case "noValidate":
		case "open":
		case "playsInline":
		case "readOnly":
		case "required":
		case "reversed":
		case "scoped":
		case "seamless":
		case "itemScope":
			s && typeof s != "function" && typeof s != "symbol"
				? e.setAttribute(a, "")
				: e.removeAttribute(a);
			break;
		case "capture":
		case "download":
			s === !0
				? e.setAttribute(a, "")
				: s !== !1 &&
						s != null &&
						typeof s != "function" &&
						typeof s != "symbol"
					? e.setAttribute(a, s)
					: e.removeAttribute(a);
			break;
		case "cols":
		case "rows":
		case "size":
		case "span":
			s != null &&
			typeof s != "function" &&
			typeof s != "symbol" &&
			!isNaN(s) &&
			1 <= s
				? e.setAttribute(a, s)
				: e.removeAttribute(a);
			break;
		case "rowSpan":
		case "start":
			s == null || typeof s == "function" || typeof s == "symbol" || isNaN(s)
				? e.removeAttribute(a)
				: e.setAttribute(a, s);
			break;
		case "popover":
			J("beforetoggle", e), J("toggle", e), kn(e, "popover", s);
			break;
		case "xlinkActuate":
			Vt(e, "http://www.w3.org/1999/xlink", "xlink:actuate", s);
			break;
		case "xlinkArcrole":
			Vt(e, "http://www.w3.org/1999/xlink", "xlink:arcrole", s);
			break;
		case "xlinkRole":
			Vt(e, "http://www.w3.org/1999/xlink", "xlink:role", s);
			break;
		case "xlinkShow":
			Vt(e, "http://www.w3.org/1999/xlink", "xlink:show", s);
			break;
		case "xlinkTitle":
			Vt(e, "http://www.w3.org/1999/xlink", "xlink:title", s);
			break;
		case "xlinkType":
			Vt(e, "http://www.w3.org/1999/xlink", "xlink:type", s);
			break;
		case "xmlBase":
			Vt(e, "http://www.w3.org/XML/1998/namespace", "xml:base", s);
			break;
		case "xmlLang":
			Vt(e, "http://www.w3.org/XML/1998/namespace", "xml:lang", s);
			break;
		case "xmlSpace":
			Vt(e, "http://www.w3.org/XML/1998/namespace", "xml:space", s);
			break;
		case "is":
			kn(e, "is", s);
			break;
		case "innerText":
		case "textContent":
			break;
		default:
			(!(2 < a.length) ||
				(a[0] !== "o" && a[0] !== "O") ||
				(a[1] !== "n" && a[1] !== "N")) &&
				((a = og.get(a) || a), kn(e, a, s));
	}
}
function ao(e, t, a, s, n, i) {
	switch (a) {
		case "style":
			xm(e, s, i);
			break;
		case "dangerouslySetInnerHTML":
			if (s != null) {
				if (typeof s != "object" || !("__html" in s)) throw Error(A(61));
				if (((a = s.__html), a != null)) {
					if (n.children != null) throw Error(A(60));
					e.innerHTML = a;
				}
			}
			break;
		case "children":
			typeof s == "string"
				? ks(e, s)
				: (typeof s == "number" || typeof s == "bigint") && ks(e, "" + s);
			break;
		case "onScroll":
			s != null && J("scroll", e);
			break;
		case "onScrollEnd":
			s != null && J("scrollend", e);
			break;
		case "onClick":
			s != null && (e.onclick = Wt);
			break;
		case "suppressContentEditableWarning":
		case "suppressHydrationWarning":
		case "innerHTML":
		case "ref":
			break;
		case "innerText":
		case "textContent":
			break;
		default:
			if (!Object.hasOwn(um, a))
				e: {
					if (
						a[0] === "o" &&
						a[1] === "n" &&
						((n = a.endsWith("Capture")),
						(t = a.slice(2, n ? a.length - 7 : void 0)),
						(i = e[We] || null),
						(i = i != null ? i[a] : null),
						typeof i == "function" && e.removeEventListener(t, i, n),
						typeof s == "function")
					) {
						typeof i != "function" &&
							i !== null &&
							(a in e
								? (e[a] = null)
								: e.hasAttribute(a) && e.removeAttribute(a)),
							e.addEventListener(t, s, n);
						break e;
					}
					a in e ? (e[a] = s) : s === !0 ? e.setAttribute(a, "") : kn(e, a, s);
				}
	}
}
function He(e, t, a) {
	switch (t) {
		case "div":
		case "span":
		case "svg":
		case "path":
		case "a":
		case "g":
		case "p":
		case "li":
			break;
		case "img": {
			J("error", e), J("load", e);
			var s = !1,
				n = !1,
				i;
			for (i in a)
				if (Object.hasOwn(a, i)) {
					var c = a[i];
					if (c != null)
						switch (i) {
							case "src":
								s = !0;
								break;
							case "srcSet":
								n = !0;
								break;
							case "children":
							case "dangerouslySetInnerHTML":
								throw Error(A(137, t));
							default:
								ce(e, t, i, c, a, null);
						}
				}
			n && ce(e, t, "srcSet", a.srcSet, a, null),
				s && ce(e, t, "src", a.src, a, null);
			return;
		}
		case "input": {
			J("invalid", e);
			var r = (i = c = n = null),
				o = null,
				u = null;
			for (s in a)
				if (Object.hasOwn(a, s)) {
					var h = a[s];
					if (h != null)
						switch (s) {
							case "name":
								n = h;
								break;
							case "type":
								c = h;
								break;
							case "checked":
								o = h;
								break;
							case "defaultChecked":
								u = h;
								break;
							case "value":
								i = h;
								break;
							case "defaultValue":
								r = h;
								break;
							case "children":
							case "dangerouslySetInnerHTML":
								if (h != null) throw Error(A(137, t));
								break;
							default:
								ce(e, t, s, h, a, null);
						}
				}
			mm(e, i, r, o, u, c, n, !1);
			return;
		}
		case "select":
			J("invalid", e), (s = c = i = null);
			for (n in a)
				if (Object.hasOwn(a, n) && ((r = a[n]), r != null))
					switch (n) {
						case "value":
							i = r;
							break;
						case "defaultValue":
							c = r;
							break;
						case "multiple":
							s = r;
						default:
							ce(e, t, n, r, a, null);
					}
			(t = i),
				(a = c),
				(e.multiple = !!s),
				t != null ? As(e, !!s, t, !1) : a != null && As(e, !!s, a, !0);
			return;
		case "textarea":
			J("invalid", e), (i = n = s = null);
			for (c in a)
				if (Object.hasOwn(a, c) && ((r = a[c]), r != null))
					switch (c) {
						case "value":
							s = r;
							break;
						case "defaultValue":
							n = r;
							break;
						case "children":
							i = r;
							break;
						case "dangerouslySetInnerHTML":
							if (r != null) throw Error(A(91));
							break;
						default:
							ce(e, t, c, r, a, null);
					}
			pm(e, s, n, i);
			return;
		case "option":
			for (o in a)
				if (Object.hasOwn(a, o) && ((s = a[o]), s != null))
					switch (o) {
						case "selected":
							e.selected = s && typeof s != "function" && typeof s != "symbol";
							break;
						default:
							ce(e, t, o, s, a, null);
					}
			return;
		case "dialog":
			J("beforetoggle", e), J("toggle", e), J("cancel", e), J("close", e);
			break;
		case "iframe":
		case "object":
			J("load", e);
			break;
		case "video":
		case "audio":
			for (s = 0; s < Xl.length; s++) J(Xl[s], e);
			break;
		case "image":
			J("error", e), J("load", e);
			break;
		case "details":
			J("toggle", e);
			break;
		case "embed":
		case "source":
		case "link":
			J("error", e), J("load", e);
		case "area":
		case "base":
		case "br":
		case "col":
		case "hr":
		case "keygen":
		case "meta":
		case "param":
		case "track":
		case "wbr":
		case "menuitem":
			for (u in a)
				if (Object.hasOwn(a, u) && ((s = a[u]), s != null))
					switch (u) {
						case "children":
						case "dangerouslySetInnerHTML":
							throw Error(A(137, t));
						default:
							ce(e, t, u, s, a, null);
					}
			return;
		default:
			if (Mo(t)) {
				for (h in a)
					Object.hasOwn(a, h) &&
						((s = a[h]), s !== void 0 && ao(e, t, h, s, a, void 0));
				return;
			}
	}
	for (r in a)
		Object.hasOwn(a, r) && ((s = a[r]), s != null && ce(e, t, r, s, a, null));
}
function Lb(e, t, a, s) {
	switch (t) {
		case "div":
		case "span":
		case "svg":
		case "path":
		case "a":
		case "g":
		case "p":
		case "li":
			break;
		case "input": {
			var n = null,
				i = null,
				c = null,
				r = null,
				o = null,
				u = null,
				h = null;
			for (g in a) {
				var m = a[g];
				if (Object.hasOwn(a, g) && m != null)
					switch (g) {
						case "checked":
							break;
						case "value":
							break;
						case "defaultValue":
							o = m;
						default:
							Object.hasOwn(s, g) || ce(e, t, g, null, s, m);
					}
			}
			for (var x in s) {
				var g = s[x];
				if (((m = a[x]), Object.hasOwn(s, x) && (g != null || m != null)))
					switch (x) {
						case "type":
							i = g;
							break;
						case "name":
							n = g;
							break;
						case "checked":
							u = g;
							break;
						case "defaultChecked":
							h = g;
							break;
						case "value":
							c = g;
							break;
						case "defaultValue":
							r = g;
							break;
						case "children":
						case "dangerouslySetInnerHTML":
							if (g != null) throw Error(A(137, t));
							break;
						default:
							g !== m && ce(e, t, x, g, s, m);
					}
			}
			Tr(e, c, r, o, u, h, i, n);
			return;
		}
		case "select":
			g = c = r = x = null;
			for (i in a)
				if (((o = a[i]), Object.hasOwn(a, i) && o != null))
					switch (i) {
						case "value":
							break;
						case "multiple":
							g = o;
						default:
							Object.hasOwn(s, i) || ce(e, t, i, null, s, o);
					}
			for (n in s)
				if (
					((i = s[n]),
					(o = a[n]),
					Object.hasOwn(s, n) && (i != null || o != null))
				)
					switch (n) {
						case "value":
							x = i;
							break;
						case "defaultValue":
							r = i;
							break;
						case "multiple":
							c = i;
						default:
							i !== o && ce(e, t, n, i, s, o);
					}
			(t = r),
				(a = c),
				(s = g),
				x != null
					? As(e, !!a, x, !1)
					: !!s != !!a &&
						(t != null ? As(e, !!a, t, !0) : As(e, !!a, a ? [] : "", !1));
			return;
		case "textarea":
			g = x = null;
			for (r in a)
				if (
					((n = a[r]), Object.hasOwn(a, r) && n != null && !Object.hasOwn(s, r))
				)
					switch (r) {
						case "value":
							break;
						case "children":
							break;
						default:
							ce(e, t, r, null, s, n);
					}
			for (c in s)
				if (
					((n = s[c]),
					(i = a[c]),
					Object.hasOwn(s, c) && (n != null || i != null))
				)
					switch (c) {
						case "value":
							x = n;
							break;
						case "defaultValue":
							g = n;
							break;
						case "children":
							break;
						case "dangerouslySetInnerHTML":
							if (n != null) throw Error(A(91));
							break;
						default:
							n !== i && ce(e, t, c, n, s, i);
					}
			hm(e, x, g);
			return;
		case "option":
			for (var N in a)
				if (
					((x = a[N]), Object.hasOwn(a, N) && x != null && !Object.hasOwn(s, N))
				)
					switch (N) {
						case "selected":
							e.selected = !1;
							break;
						default:
							ce(e, t, N, null, s, x);
					}
			for (o in s)
				if (
					((x = s[o]),
					(g = a[o]),
					Object.hasOwn(s, o) && x !== g && (x != null || g != null))
				)
					switch (o) {
						case "selected":
							e.selected = x && typeof x != "function" && typeof x != "symbol";
							break;
						default:
							ce(e, t, o, x, s, g);
					}
			return;
		case "img":
		case "link":
		case "area":
		case "base":
		case "br":
		case "col":
		case "embed":
		case "hr":
		case "keygen":
		case "meta":
		case "param":
		case "source":
		case "track":
		case "wbr":
		case "menuitem":
			for (var E in a)
				(x = a[E]),
					Object.hasOwn(a, E) &&
						x != null &&
						!Object.hasOwn(s, E) &&
						ce(e, t, E, null, s, x);
			for (u in s)
				if (
					((x = s[u]),
					(g = a[u]),
					Object.hasOwn(s, u) && x !== g && (x != null || g != null))
				)
					switch (u) {
						case "children":
						case "dangerouslySetInnerHTML":
							if (x != null) throw Error(A(137, t));
							break;
						default:
							ce(e, t, u, x, s, g);
					}
			return;
		default:
			if (Mo(t)) {
				for (var j in a)
					(x = a[j]),
						Object.hasOwn(a, j) &&
							x !== void 0 &&
							!Object.hasOwn(s, j) &&
							ao(e, t, j, void 0, s, x);
				for (h in s)
					(x = s[h]),
						(g = a[h]),
						!Object.hasOwn(s, h) ||
							x === g ||
							(x === void 0 && g === void 0) ||
							ao(e, t, h, x, s, g);
				return;
			}
	}
	for (var d in a)
		(x = a[d]),
			Object.hasOwn(a, d) &&
				x != null &&
				!Object.hasOwn(s, d) &&
				ce(e, t, d, null, s, x);
	for (m in s)
		(x = s[m]),
			(g = a[m]),
			!Object.hasOwn(s, m) ||
				x === g ||
				(x == null && g == null) ||
				ce(e, t, m, x, s, g);
}
function Zd(e) {
	switch (e) {
		case "css":
		case "script":
		case "font":
		case "img":
		case "image":
		case "input":
		case "link":
			return !0;
		default:
			return !1;
	}
}
function kb() {
	if (typeof performance.getEntriesByType == "function") {
		for (
			var e = 0, t = 0, a = performance.getEntriesByType("resource"), s = 0;
			s < a.length;
			s++
		) {
			var n = a[s],
				i = n.transferSize,
				c = n.initiatorType,
				r = n.duration;
			if (i && r && Zd(c)) {
				for (c = 0, r = n.responseEnd, s += 1; s < a.length; s++) {
					var o = a[s],
						u = o.startTime;
					if (u > r) break;
					var h = o.transferSize,
						m = o.initiatorType;
					h &&
						Zd(m) &&
						((o = o.responseEnd), (c += h * (o < r ? 1 : (r - u) / (o - u))));
				}
				if ((--s, (t += (8 * (i + c)) / (n.duration / 1e3)), e++, 10 < e))
					break;
			}
		}
		if (0 < e) return t / e / 1e6;
	}
	return navigator.connection &&
		((e = navigator.connection.downlink), typeof e == "number")
		? e
		: 5;
}
var so = null,
	lo = null;
function Ti(e) {
	return e.nodeType === 9 ? e : e.ownerDocument;
}
function $d(e) {
	switch (e) {
		case "http://www.w3.org/2000/svg":
			return 1;
		case "http://www.w3.org/1998/Math/MathML":
			return 2;
		default:
			return 0;
	}
}
function vp(e, t) {
	if (e === 0)
		switch (t) {
			case "svg":
				return 1;
			case "math":
				return 2;
			default:
				return 0;
		}
	return e === 1 && t === "foreignObject" ? 0 : e;
}
function no(e, t) {
	return (
		e === "textarea" ||
		e === "noscript" ||
		typeof t.children == "string" ||
		typeof t.children == "number" ||
		typeof t.children == "bigint" ||
		(typeof t.dangerouslySetInnerHTML == "object" &&
			t.dangerouslySetInnerHTML !== null &&
			t.dangerouslySetInnerHTML.__html != null)
	);
}
var lr = null;
function Bb() {
	var e = window.event;
	return e && e.type === "popstate"
		? e === lr
			? !1
			: ((lr = e), !0)
		: ((lr = null), !1);
}
var jp = typeof setTimeout == "function" ? setTimeout : void 0,
	qb = typeof clearTimeout == "function" ? clearTimeout : void 0,
	Kd = typeof Promise == "function" ? Promise : void 0,
	Hb =
		typeof queueMicrotask == "function"
			? queueMicrotask
			: typeof Kd < "u"
				? (e) => Kd.resolve(null).then(e).catch(Yb)
				: jp;
function Yb(e) {
	setTimeout(() => {
		throw e;
	});
}
function Ha(e) {
	return e === "head";
}
function Jd(e, t) {
	var a = t,
		s = 0;
	do {
		var n = a.nextSibling;
		if ((e.removeChild(a), n && n.nodeType === 8))
			if (((a = n.data), a === "/$" || a === "/&")) {
				if (s === 0) {
					e.removeChild(n), Xs(t);
					return;
				}
				s--;
			} else if (
				a === "$" ||
				a === "$?" ||
				a === "$~" ||
				a === "$!" ||
				a === "&"
			)
				s++;
			else if (a === "html") Ul(e.ownerDocument.documentElement);
			else if (a === "head") {
				(a = e.ownerDocument.head), Ul(a);
				for (var i = a.firstChild; i; ) {
					var c = i.nextSibling,
						r = i.nodeName;
					i[tn] ||
						r === "SCRIPT" ||
						r === "STYLE" ||
						(r === "LINK" && i.rel.toLowerCase() === "stylesheet") ||
						a.removeChild(i),
						(i = c);
				}
			} else a === "body" && Ul(e.ownerDocument.body);
		a = n;
	} while (a);
	Xs(t);
}
function Fd(e, t) {
	var a = e;
	e = 0;
	do {
		var s = a.nextSibling;
		if (
			(a.nodeType === 1
				? t
					? ((a._stashedDisplay = a.style.display), (a.style.display = "none"))
					: ((a.style.display = a._stashedDisplay || ""),
						a.getAttribute("style") === "" && a.removeAttribute("style"))
				: a.nodeType === 3 &&
					(t
						? ((a._stashedText = a.nodeValue), (a.nodeValue = ""))
						: (a.nodeValue = a._stashedText || "")),
			s && s.nodeType === 8)
		)
			if (((a = s.data), a === "/$")) {
				if (e === 0) break;
				e--;
			} else (a !== "$" && a !== "$?" && a !== "$~" && a !== "$!") || e++;
		a = s;
	} while (a);
}
function io(e) {
	var t = e.firstChild;
	for (t && t.nodeType === 10 && (t = t.nextSibling); t; ) {
		var a = t;
		switch (((t = t.nextSibling), a.nodeName)) {
			case "HTML":
			case "HEAD":
			case "BODY":
				io(a), Do(a);
				continue;
			case "SCRIPT":
			case "STYLE":
				continue;
			case "LINK":
				if (a.rel.toLowerCase() === "stylesheet") continue;
		}
		e.removeChild(a);
	}
}
function Gb(e, t, a, s) {
	for (; e.nodeType === 1; ) {
		var n = a;
		if (e.nodeName.toLowerCase() !== t.toLowerCase()) {
			if (!s && (e.nodeName !== "INPUT" || e.type !== "hidden")) break;
		} else if (s) {
			if (!e[tn])
				switch (t) {
					case "meta":
						if (!e.hasAttribute("itemprop")) break;
						return e;
					case "link":
						if (
							((i = e.getAttribute("rel")),
							i === "stylesheet" && e.hasAttribute("data-precedence"))
						)
							break;
						if (
							i !== n.rel ||
							e.getAttribute("href") !==
								(n.href == null || n.href === "" ? null : n.href) ||
							e.getAttribute("crossorigin") !==
								(n.crossOrigin == null ? null : n.crossOrigin) ||
							e.getAttribute("title") !== (n.title == null ? null : n.title)
						)
							break;
						return e;
					case "style":
						if (e.hasAttribute("data-precedence")) break;
						return e;
					case "script":
						if (
							((i = e.getAttribute("src")),
							(i !== (n.src == null ? null : n.src) ||
								e.getAttribute("type") !== (n.type == null ? null : n.type) ||
								e.getAttribute("crossorigin") !==
									(n.crossOrigin == null ? null : n.crossOrigin)) &&
								i &&
								e.hasAttribute("async") &&
								!e.hasAttribute("itemprop"))
						)
							break;
						return e;
					default:
						return e;
				}
		} else if (t === "input" && e.type === "hidden") {
			var i = n.name == null ? null : "" + n.name;
			if (n.type === "hidden" && e.getAttribute("name") === i) return e;
		} else return e;
		if (((e = St(e.nextSibling)), e === null)) break;
	}
	return null;
}
function Vb(e, t, a) {
	if (t === "") return null;
	for (; e.nodeType !== 3; )
		if (
			((e.nodeType !== 1 || e.nodeName !== "INPUT" || e.type !== "hidden") &&
				!a) ||
			((e = St(e.nextSibling)), e === null)
		)
			return null;
	return e;
}
function Np(e, t) {
	for (; e.nodeType !== 8; )
		if (
			((e.nodeType !== 1 || e.nodeName !== "INPUT" || e.type !== "hidden") &&
				!t) ||
			((e = St(e.nextSibling)), e === null)
		)
			return null;
	return e;
}
function co(e) {
	return e.data === "$?" || e.data === "$~";
}
function ro(e) {
	return (
		e.data === "$!" ||
		(e.data === "$?" && e.ownerDocument.readyState !== "loading")
	);
}
function Qb(e, t) {
	var a = e.ownerDocument;
	if (e.data === "$~") e._reactRetry = t;
	else if (e.data !== "$?" || a.readyState !== "loading") t();
	else {
		var s = () => {
			t(), a.removeEventListener("DOMContentLoaded", s);
		};
		a.addEventListener("DOMContentLoaded", s), (e._reactRetry = s);
	}
}
function St(e) {
	for (; e != null; e = e.nextSibling) {
		var t = e.nodeType;
		if (t === 1 || t === 3) break;
		if (t === 8) {
			if (
				((t = e.data),
				t === "$" ||
					t === "$!" ||
					t === "$?" ||
					t === "$~" ||
					t === "&" ||
					t === "F!" ||
					t === "F")
			)
				break;
			if (t === "/$" || t === "/&") return null;
		}
	}
	return e;
}
var oo = null;
function Wd(e) {
	e = e.nextSibling;
	for (var t = 0; e; ) {
		if (e.nodeType === 8) {
			var a = e.data;
			if (a === "/$" || a === "/&") {
				if (t === 0) return St(e.nextSibling);
				t--;
			} else
				(a !== "$" && a !== "$!" && a !== "$?" && a !== "$~" && a !== "&") ||
					t++;
		}
		e = e.nextSibling;
	}
	return null;
}
function Pd(e) {
	e = e.previousSibling;
	for (var t = 0; e; ) {
		if (e.nodeType === 8) {
			var a = e.data;
			if (a === "$" || a === "$!" || a === "$?" || a === "$~" || a === "&") {
				if (t === 0) return e;
				t--;
			} else (a !== "/$" && a !== "/&") || t++;
		}
		e = e.previousSibling;
	}
	return null;
}
function Sp(e, t, a) {
	switch (((t = Ti(a)), e)) {
		case "html":
			if (((e = t.documentElement), !e)) throw Error(A(452));
			return e;
		case "head":
			if (((e = t.head), !e)) throw Error(A(453));
			return e;
		case "body":
			if (((e = t.body), !e)) throw Error(A(454));
			return e;
		default:
			throw Error(A(451));
	}
}
function Ul(e) {
	for (var t = e.attributes; t.length; ) e.removeAttributeNode(t[0]);
	Do(e);
}
var wt = new Map(),
	Id = new Set();
function _i(e) {
	return typeof e.getRootNode == "function"
		? e.getRootNode()
		: e.nodeType === 9
			? e
			: e.ownerDocument;
}
var ra = te.d;
te.d = { f: Xb, r: Zb, D: $b, C: Kb, L: Jb, m: Fb, X: Pb, S: Wb, M: Ib };
function Xb() {
	var e = ra.f(),
		t = Fi();
	return e || t;
}
function Zb(e) {
	var t = Ks(e);
	t !== null && t.tag === 5 && t.type === "form" ? xh(t) : ra.r(e);
}
var Ps = typeof document > "u" ? null : document;
function wp(e, t, a) {
	var s = Ps;
	if (s && typeof t == "string" && t) {
		var n = yt(t);
		(n = 'link[rel="' + e + '"][href="' + n + '"]'),
			typeof a == "string" && (n += '[crossorigin="' + a + '"]'),
			Id.has(n) ||
				(Id.add(n),
				(e = { rel: e, crossOrigin: a, href: t }),
				s.querySelector(n) === null &&
					((t = s.createElement("link")),
					He(t, "link", e),
					Me(t),
					s.head.appendChild(t)));
	}
}
function $b(e) {
	ra.D(e), wp("dns-prefetch", e, null);
}
function Kb(e, t) {
	ra.C(e, t), wp("preconnect", e, t);
}
function Jb(e, t, a) {
	ra.L(e, t, a);
	var s = Ps;
	if (s && e && t) {
		var n = 'link[rel="preload"][as="' + yt(t) + '"]';
		t === "image" && a && a.imageSrcSet
			? ((n += '[imagesrcset="' + yt(a.imageSrcSet) + '"]'),
				typeof a.imageSizes == "string" &&
					(n += '[imagesizes="' + yt(a.imageSizes) + '"]'))
			: (n += '[href="' + yt(e) + '"]');
		var i = n;
		switch (t) {
			case "style":
				i = Qs(e);
				break;
			case "script":
				i = Is(e);
		}
		wt.has(i) ||
			((e = ge(
				{
					rel: "preload",
					href: t === "image" && a && a.imageSrcSet ? void 0 : e,
					as: t,
				},
				a,
			)),
			wt.set(i, e),
			s.querySelector(n) !== null ||
				(t === "style" && s.querySelector(rn(i))) ||
				(t === "script" && s.querySelector(on(i))) ||
				((t = s.createElement("link")),
				He(t, "link", e),
				Me(t),
				s.head.appendChild(t)));
	}
}
function Fb(e, t) {
	ra.m(e, t);
	var a = Ps;
	if (a && e) {
		var s = t && typeof t.as == "string" ? t.as : "script",
			n = 'link[rel="modulepreload"][as="' + yt(s) + '"][href="' + yt(e) + '"]',
			i = n;
		switch (s) {
			case "audioworklet":
			case "paintworklet":
			case "serviceworker":
			case "sharedworker":
			case "worker":
			case "script":
				i = Is(e);
		}
		if (
			!wt.has(i) &&
			((e = ge({ rel: "modulepreload", href: e }, t)),
			wt.set(i, e),
			a.querySelector(n) === null)
		) {
			switch (s) {
				case "audioworklet":
				case "paintworklet":
				case "serviceworker":
				case "sharedworker":
				case "worker":
				case "script":
					if (a.querySelector(on(i))) return;
			}
			(s = a.createElement("link")),
				He(s, "link", e),
				Me(s),
				a.head.appendChild(s);
		}
	}
}
function Wb(e, t, a) {
	ra.S(e, t, a);
	var s = Ps;
	if (s && e) {
		var n = _s(s).hoistableStyles,
			i = Qs(e);
		t = t || "default";
		var c = n.get(i);
		if (!c) {
			var r = { loading: 0, preload: null };
			if ((c = s.querySelector(rn(i)))) r.loading = 5;
			else {
				(e = ge({ rel: "stylesheet", href: e, "data-precedence": t }, a)),
					(a = wt.get(i)) && gu(e, a);
				var o = (c = s.createElement("link"));
				Me(o),
					He(o, "link", e),
					(o._p = new Promise((u, h) => {
						(o.onload = u), (o.onerror = h);
					})),
					o.addEventListener("load", () => {
						r.loading |= 1;
					}),
					o.addEventListener("error", () => {
						r.loading |= 2;
					}),
					(r.loading |= 4),
					Kn(c, t, s);
			}
			(c = { type: "stylesheet", instance: c, count: 1, state: r }),
				n.set(i, c);
		}
	}
}
function Pb(e, t) {
	ra.X(e, t);
	var a = Ps;
	if (a && e) {
		var s = _s(a).hoistableScripts,
			n = Is(e),
			i = s.get(n);
		i ||
			((i = a.querySelector(on(n))),
			i ||
				((e = ge({ src: e, async: !0 }, t)),
				(t = wt.get(n)) && bu(e, t),
				(i = a.createElement("script")),
				Me(i),
				He(i, "link", e),
				a.head.appendChild(i)),
			(i = { type: "script", instance: i, count: 1, state: null }),
			s.set(n, i));
	}
}
function Ib(e, t) {
	ra.M(e, t);
	var a = Ps;
	if (a && e) {
		var s = _s(a).hoistableScripts,
			n = Is(e),
			i = s.get(n);
		i ||
			((i = a.querySelector(on(n))),
			i ||
				((e = ge({ src: e, async: !0, type: "module" }, t)),
				(t = wt.get(n)) && bu(e, t),
				(i = a.createElement("script")),
				Me(i),
				He(i, "link", e),
				a.head.appendChild(i)),
			(i = { type: "script", instance: i, count: 1, state: null }),
			s.set(n, i));
	}
}
function ef(e, t, a, s) {
	var n = (n = Ea.current) ? _i(n) : null;
	if (!n) throw Error(A(446));
	switch (e) {
		case "meta":
		case "title":
			return null;
		case "style":
			return typeof a.precedence == "string" && typeof a.href == "string"
				? ((t = Qs(a.href)),
					(a = _s(n).hoistableStyles),
					(s = a.get(t)),
					s ||
						((s = { type: "style", instance: null, count: 0, state: null }),
						a.set(t, s)),
					s)
				: { type: "void", instance: null, count: 0, state: null };
		case "link":
			if (
				a.rel === "stylesheet" &&
				typeof a.href == "string" &&
				typeof a.precedence == "string"
			) {
				e = Qs(a.href);
				var i = _s(n).hoistableStyles,
					c = i.get(e);
				if (
					(c ||
						((n = n.ownerDocument || n),
						(c = {
							type: "stylesheet",
							instance: null,
							count: 0,
							state: { loading: 0, preload: null },
						}),
						i.set(e, c),
						(i = n.querySelector(rn(e))) &&
							!i._p &&
							((c.instance = i), (c.state.loading = 5)),
						wt.has(e) ||
							((a = {
								rel: "preload",
								as: "style",
								href: a.href,
								crossOrigin: a.crossOrigin,
								integrity: a.integrity,
								media: a.media,
								hrefLang: a.hrefLang,
								referrerPolicy: a.referrerPolicy,
							}),
							wt.set(e, a),
							i || ey(n, e, a, c.state))),
					t && s === null)
				)
					throw Error(A(528, ""));
				return c;
			}
			if (t && s !== null) throw Error(A(529, ""));
			return null;
		case "script":
			return (
				(t = a.async),
				(a = a.src),
				typeof a == "string" &&
				t &&
				typeof t != "function" &&
				typeof t != "symbol"
					? ((t = Is(a)),
						(a = _s(n).hoistableScripts),
						(s = a.get(t)),
						s ||
							((s = { type: "script", instance: null, count: 0, state: null }),
							a.set(t, s)),
						s)
					: { type: "void", instance: null, count: 0, state: null }
			);
		default:
			throw Error(A(444, e));
	}
}
function Qs(e) {
	return 'href="' + yt(e) + '"';
}
function rn(e) {
	return 'link[rel="stylesheet"][' + e + "]";
}
function Ep(e) {
	return ge({}, e, { "data-precedence": e.precedence, precedence: null });
}
function ey(e, t, a, s) {
	e.querySelector('link[rel="preload"][as="style"][' + t + "]")
		? (s.loading = 1)
		: ((t = e.createElement("link")),
			(s.preload = t),
			t.addEventListener("load", () => (s.loading |= 1)),
			t.addEventListener("error", () => (s.loading |= 2)),
			He(t, "link", a),
			Me(t),
			e.head.appendChild(t));
}
function Is(e) {
	return '[src="' + yt(e) + '"]';
}
function on(e) {
	return "script[async]" + e;
}
function tf(e, t, a) {
	if ((t.count++, t.instance === null))
		switch (t.type) {
			case "style": {
				var s = e.querySelector('style[data-href~="' + yt(a.href) + '"]');
				if (s) return (t.instance = s), Me(s), s;
				var n = ge({}, a, {
					"data-href": a.href,
					"data-precedence": a.precedence,
					href: null,
					precedence: null,
				});
				return (
					(s = (e.ownerDocument || e).createElement("style")),
					Me(s),
					He(s, "style", n),
					Kn(s, a.precedence, e),
					(t.instance = s)
				);
			}
			case "stylesheet": {
				n = Qs(a.href);
				var i = e.querySelector(rn(n));
				if (i) return (t.state.loading |= 4), (t.instance = i), Me(i), i;
				(s = Ep(a)),
					(n = wt.get(n)) && gu(s, n),
					(i = (e.ownerDocument || e).createElement("link")),
					Me(i);
				var c = i;
				return (
					(c._p = new Promise((r, o) => {
						(c.onload = r), (c.onerror = o);
					})),
					He(i, "link", s),
					(t.state.loading |= 4),
					Kn(i, a.precedence, e),
					(t.instance = i)
				);
			}
			case "script":
				return (
					(i = Is(a.src)),
					(n = e.querySelector(on(i)))
						? ((t.instance = n), Me(n), n)
						: ((s = a),
							(n = wt.get(i)) && ((s = ge({}, a)), bu(s, n)),
							(e = e.ownerDocument || e),
							(n = e.createElement("script")),
							Me(n),
							He(n, "link", s),
							e.head.appendChild(n),
							(t.instance = n))
				);
			case "void":
				return null;
			default:
				throw Error(A(443, t.type));
		}
	else
		t.type === "stylesheet" &&
			!(t.state.loading & 4) &&
			((s = t.instance), (t.state.loading |= 4), Kn(s, a.precedence, e));
	return t.instance;
}
function Kn(e, t, a) {
	for (
		var s = a.querySelectorAll(
				'link[rel="stylesheet"][data-precedence],style[data-precedence]',
			),
			n = s.length ? s[s.length - 1] : null,
			i = n,
			c = 0;
		c < s.length;
		c++
	) {
		var r = s[c];
		if (r.dataset.precedence === t) i = r;
		else if (i !== n) break;
	}
	i
		? i.parentNode.insertBefore(e, i.nextSibling)
		: ((t = a.nodeType === 9 ? a.head : a), t.insertBefore(e, t.firstChild));
}
function gu(e, t) {
	e.crossOrigin == null && (e.crossOrigin = t.crossOrigin),
		e.referrerPolicy == null && (e.referrerPolicy = t.referrerPolicy),
		e.title == null && (e.title = t.title);
}
function bu(e, t) {
	e.crossOrigin == null && (e.crossOrigin = t.crossOrigin),
		e.referrerPolicy == null && (e.referrerPolicy = t.referrerPolicy),
		e.integrity == null && (e.integrity = t.integrity);
}
var Jn = null;
function af(e, t, a) {
	if (Jn === null) {
		var s = new Map(),
			n = (Jn = new Map());
		n.set(a, s);
	} else (n = Jn), (s = n.get(a)), s || ((s = new Map()), n.set(a, s));
	if (s.has(e)) return s;
	for (
		s.set(e, null), a = a.getElementsByTagName(e), n = 0;
		n < a.length;
		n++
	) {
		var i = a[n];
		if (
			!(
				i[tn] ||
				i[ke] ||
				(e === "link" && i.getAttribute("rel") === "stylesheet")
			) &&
			i.namespaceURI !== "http://www.w3.org/2000/svg"
		) {
			var c = i.getAttribute(t) || "";
			c = e + c;
			var r = s.get(c);
			r ? r.push(i) : s.set(c, [i]);
		}
	}
	return s;
}
function sf(e, t, a) {
	(e = e.ownerDocument || e),
		e.head.insertBefore(
			a,
			t === "title" ? e.querySelector("head > title") : null,
		);
}
function ty(e, t, a) {
	if (a === 1 || t.itemProp != null) return !1;
	switch (e) {
		case "meta":
		case "title":
			return !0;
		case "style":
			if (
				typeof t.precedence != "string" ||
				typeof t.href != "string" ||
				t.href === ""
			)
				break;
			return !0;
		case "link":
			if (
				typeof t.rel != "string" ||
				typeof t.href != "string" ||
				t.href === "" ||
				t.onLoad ||
				t.onError
			)
				break;
			switch (t.rel) {
				case "stylesheet":
					return (e = t.disabled), typeof t.precedence == "string" && e == null;
				default:
					return !0;
			}
		case "script":
			if (
				t.async &&
				typeof t.async != "function" &&
				typeof t.async != "symbol" &&
				!t.onLoad &&
				!t.onError &&
				t.src &&
				typeof t.src == "string"
			)
				return !0;
	}
	return !1;
}
function Cp(e) {
	return !(e.type === "stylesheet" && !(e.state.loading & 3));
}
function ay(e, t, a, s) {
	if (
		a.type === "stylesheet" &&
		(typeof s.media != "string" || matchMedia(s.media).matches !== !1) &&
		!(a.state.loading & 4)
	) {
		if (a.instance === null) {
			var n = Qs(s.href),
				i = t.querySelector(rn(n));
			if (i) {
				(t = i._p),
					t !== null &&
						typeof t == "object" &&
						typeof t.then == "function" &&
						(e.count++, (e = Ai.bind(e)), t.then(e, e)),
					(a.state.loading |= 4),
					(a.instance = i),
					Me(i);
				return;
			}
			(i = t.ownerDocument || t),
				(s = Ep(s)),
				(n = wt.get(n)) && gu(s, n),
				(i = i.createElement("link")),
				Me(i);
			var c = i;
			(c._p = new Promise((r, o) => {
				(c.onload = r), (c.onerror = o);
			})),
				He(i, "link", s),
				(a.instance = i);
		}
		e.stylesheets === null && (e.stylesheets = new Map()),
			e.stylesheets.set(a, t),
			(t = a.state.preload) &&
				!(a.state.loading & 3) &&
				(e.count++,
				(a = Ai.bind(e)),
				t.addEventListener("load", a),
				t.addEventListener("error", a));
	}
}
var nr = 0;
function sy(e, t) {
	return (
		e.stylesheets && e.count === 0 && Fn(e, e.stylesheets),
		0 < e.count || 0 < e.imgCount
			? (a) => {
					var s = setTimeout(() => {
						if ((e.stylesheets && Fn(e, e.stylesheets), e.unsuspend)) {
							var i = e.unsuspend;
							(e.unsuspend = null), i();
						}
					}, 6e4 + t);
					0 < e.imgBytes && nr === 0 && (nr = 62500 * kb());
					var n = setTimeout(
						() => {
							if (
								((e.waitingForImages = !1),
								e.count === 0 &&
									(e.stylesheets && Fn(e, e.stylesheets), e.unsuspend))
							) {
								var i = e.unsuspend;
								(e.unsuspend = null), i();
							}
						},
						(e.imgBytes > nr ? 50 : 800) + t,
					);
					return (
						(e.unsuspend = a),
						() => {
							(e.unsuspend = null), clearTimeout(s), clearTimeout(n);
						}
					);
				}
			: null
	);
}
function Ai() {
	if (
		(this.count--,
		this.count === 0 && (this.imgCount === 0 || !this.waitingForImages))
	) {
		if (this.stylesheets) Fn(this, this.stylesheets);
		else if (this.unsuspend) {
			var e = this.unsuspend;
			(this.unsuspend = null), e();
		}
	}
}
var Ri = null;
function Fn(e, t) {
	(e.stylesheets = null),
		e.unsuspend !== null &&
			(e.count++, (Ri = new Map()), t.forEach(ly, e), (Ri = null), Ai.call(e));
}
function ly(e, t) {
	if (!(t.state.loading & 4)) {
		var a = Ri.get(e);
		if (a) var s = a.get(null);
		else {
			(a = new Map()), Ri.set(e, a);
			for (
				var n = e.querySelectorAll(
						"link[data-precedence],style[data-precedence]",
					),
					i = 0;
				i < n.length;
				i++
			) {
				var c = n[i];
				(c.nodeName === "LINK" || c.getAttribute("media") !== "not all") &&
					(a.set(c.dataset.precedence, c), (s = c));
			}
			s && a.set(null, s);
		}
		(n = t.instance),
			(c = n.getAttribute("data-precedence")),
			(i = a.get(c) || s),
			i === s && a.set(null, n),
			a.set(c, n),
			this.count++,
			(s = Ai.bind(this)),
			n.addEventListener("load", s),
			n.addEventListener("error", s),
			i
				? i.parentNode.insertBefore(n, i.nextSibling)
				: ((e = e.nodeType === 9 ? e.head : e),
					e.insertBefore(n, e.firstChild)),
			(t.state.loading |= 4);
	}
}
var $l = {
	$$typeof: Ft,
	Provider: null,
	Consumer: null,
	_currentValue: $a,
	_currentValue2: $a,
	_threadCount: 0,
};
function ny(e, t, a, s, n, i, c, r, o) {
	(this.tag = 1),
		(this.containerInfo = e),
		(this.pingCache = this.current = this.pendingChildren = null),
		(this.timeoutHandle = -1),
		(this.callbackNode =
			this.next =
			this.pendingContext =
			this.context =
			this.cancelPendingCommit =
				null),
		(this.callbackPriority = 0),
		(this.expirationTimes = _c(-1)),
		(this.entangledLanes =
			this.shellSuspendCounter =
			this.errorRecoveryDisabledLanes =
			this.expiredLanes =
			this.warmLanes =
			this.pingedLanes =
			this.suspendedLanes =
			this.pendingLanes =
				0),
		(this.entanglements = _c(0)),
		(this.hiddenUpdates = _c(null)),
		(this.identifierPrefix = s),
		(this.onUncaughtError = n),
		(this.onCaughtError = i),
		(this.onRecoverableError = c),
		(this.pooledCache = null),
		(this.pooledCacheLanes = 0),
		(this.formState = o),
		(this.incompleteTransitions = new Map());
}
function Tp(e, t, a, s, n, i, c, r, o, u, h, m) {
	return (
		(e = new ny(e, t, a, c, o, u, h, m, r)),
		(t = 1),
		i === !0 && (t |= 24),
		(i = at(3, null, null, t)),
		(e.current = i),
		(i.stateNode = e),
		(t = Qo()),
		t.refCount++,
		(e.pooledCache = t),
		t.refCount++,
		(i.memoizedState = { element: s, isDehydrated: a, cache: t }),
		$o(i),
		e
	);
}
function _p(e) {
	return e ? ((e = ws), e) : ws;
}
function Ap(e, t, a, s, n, i) {
	(n = _p(n)),
		s.context === null ? (s.context = n) : (s.pendingContext = n),
		(s = Ta(t)),
		(s.payload = { element: a }),
		(i = i === void 0 ? null : i),
		i !== null && (s.callback = i),
		(a = _a(e, s, t)),
		a !== null && (Fe(a, e, t), Tl(a, e, t));
}
function lf(e, t) {
	if (((e = e.memoizedState), e !== null && e.dehydrated !== null)) {
		var a = e.retryLane;
		e.retryLane = a !== 0 && a < t ? a : t;
	}
}
function yu(e, t) {
	lf(e, t), (e = e.alternate) && lf(e, t);
}
function Rp(e) {
	if (e.tag === 13 || e.tag === 31) {
		var t = is(e, 67108864);
		t !== null && Fe(t, e, 67108864), yu(e, 67108864);
	}
}
function nf(e) {
	if (e.tag === 13 || e.tag === 31) {
		var t = ct();
		t = Ro(t);
		var a = is(e, t);
		a !== null && Fe(a, e, t), yu(e, t);
	}
}
var Oi = !0;
function iy(e, t, a, s) {
	var n = G.T;
	G.T = null;
	var i = te.p;
	try {
		(te.p = 2), vu(e, t, a, s);
	} finally {
		(te.p = i), (G.T = n);
	}
}
function cy(e, t, a, s) {
	var n = G.T;
	G.T = null;
	var i = te.p;
	try {
		(te.p = 8), vu(e, t, a, s);
	} finally {
		(te.p = i), (G.T = n);
	}
}
function vu(e, t, a, s) {
	if (Oi) {
		var n = uo(s);
		if (n === null) sr(e, t, s, Di, a), cf(e, s);
		else if (oy(n, e, t, a, s)) s.stopPropagation();
		else if ((cf(e, s), t & 4 && -1 < ry.indexOf(e))) {
			for (; n !== null; ) {
				var i = Ks(n);
				if (i !== null)
					switch (i.tag) {
						case 3:
							if (((i = i.stateNode), i.current.memoizedState.isDehydrated)) {
								var c = Qa(i.pendingLanes);
								if (c !== 0) {
									var r = i;
									for (r.pendingLanes |= 2, r.entangledLanes |= 2; c; ) {
										var o = 1 << (31 - it(c));
										(r.entanglements[1] |= o), (c &= ~o);
									}
									Yt(i), !(ee & 6) && ((ji = lt() + 500), cn(0));
								}
							}
							break;
						case 31:
						case 13:
							(r = is(i, 2)), r !== null && Fe(r, i, 2), Fi(), yu(i, 2);
					}
				if (((i = uo(s)), i === null && sr(e, t, s, Di, a), i === n)) break;
				n = i;
			}
			n !== null && s.stopPropagation();
		} else sr(e, t, s, null, a);
	}
}
function uo(e) {
	return (e = zo(e)), ju(e);
}
var Di = null;
function ju(e) {
	if (((Di = null), (e = bs(e)), e !== null)) {
		var t = Wl(e);
		if (t === null) e = null;
		else {
			var a = t.tag;
			if (a === 13) {
				if (((e = Ff(t)), e !== null)) return e;
				e = null;
			} else if (a === 31) {
				if (((e = Wf(t)), e !== null)) return e;
				e = null;
			} else if (a === 3) {
				if (t.stateNode.current.memoizedState.isDehydrated)
					return t.tag === 3 ? t.stateNode.containerInfo : null;
				e = null;
			} else t !== e && (e = null);
		}
	}
	return (Di = e), null;
}
function Op(e) {
	switch (e) {
		case "beforetoggle":
		case "cancel":
		case "click":
		case "close":
		case "contextmenu":
		case "copy":
		case "cut":
		case "auxclick":
		case "dblclick":
		case "dragend":
		case "dragstart":
		case "drop":
		case "focusin":
		case "focusout":
		case "input":
		case "invalid":
		case "keydown":
		case "keypress":
		case "keyup":
		case "mousedown":
		case "mouseup":
		case "paste":
		case "pause":
		case "play":
		case "pointercancel":
		case "pointerdown":
		case "pointerup":
		case "ratechange":
		case "reset":
		case "resize":
		case "seeked":
		case "submit":
		case "toggle":
		case "touchcancel":
		case "touchend":
		case "touchstart":
		case "volumechange":
		case "change":
		case "selectionchange":
		case "textInput":
		case "compositionstart":
		case "compositionend":
		case "compositionupdate":
		case "beforeblur":
		case "afterblur":
		case "beforeinput":
		case "blur":
		case "fullscreenchange":
		case "focus":
		case "hashchange":
		case "popstate":
		case "select":
		case "selectstart":
			return 2;
		case "drag":
		case "dragenter":
		case "dragexit":
		case "dragleave":
		case "dragover":
		case "mousemove":
		case "mouseout":
		case "mouseover":
		case "pointermove":
		case "pointerout":
		case "pointerover":
		case "scroll":
		case "touchmove":
		case "wheel":
		case "mouseenter":
		case "mouseleave":
		case "pointerenter":
		case "pointerleave":
			return 8;
		case "message":
			switch ($x()) {
				case tm:
					return 2;
				case am:
					return 8;
				case ci:
				case Kx:
					return 32;
				case sm:
					return 268435456;
				default:
					return 32;
			}
		default:
			return 32;
	}
}
var fo = !1,
	Oa = null,
	Da = null,
	Ma = null,
	Kl = new Map(),
	Jl = new Map(),
	ya = [],
	ry =
		"mousedown mouseup touchcancel touchend touchstart auxclick dblclick pointercancel pointerdown pointerup dragend dragstart drop compositionend compositionstart keydown keypress keyup input textInput copy cut paste click change contextmenu reset".split(
			" ",
		);
function cf(e, t) {
	switch (e) {
		case "focusin":
		case "focusout":
			Oa = null;
			break;
		case "dragenter":
		case "dragleave":
			Da = null;
			break;
		case "mouseover":
		case "mouseout":
			Ma = null;
			break;
		case "pointerover":
		case "pointerout":
			Kl.delete(t.pointerId);
			break;
		case "gotpointercapture":
		case "lostpointercapture":
			Jl.delete(t.pointerId);
	}
}
function ml(e, t, a, s, n, i) {
	return e === null || e.nativeEvent !== i
		? ((e = {
				blockedOn: t,
				domEventName: a,
				eventSystemFlags: s,
				nativeEvent: i,
				targetContainers: [n],
			}),
			t !== null && ((t = Ks(t)), t !== null && Rp(t)),
			e)
		: ((e.eventSystemFlags |= s),
			(t = e.targetContainers),
			n !== null && t.indexOf(n) === -1 && t.push(n),
			e);
}
function oy(e, t, a, s, n) {
	switch (t) {
		case "focusin":
			return (Oa = ml(Oa, e, t, a, s, n)), !0;
		case "dragenter":
			return (Da = ml(Da, e, t, a, s, n)), !0;
		case "mouseover":
			return (Ma = ml(Ma, e, t, a, s, n)), !0;
		case "pointerover": {
			var i = n.pointerId;
			return Kl.set(i, ml(Kl.get(i) || null, e, t, a, s, n)), !0;
		}
		case "gotpointercapture":
			return (
				(i = n.pointerId), Jl.set(i, ml(Jl.get(i) || null, e, t, a, s, n)), !0
			);
	}
	return !1;
}
function Dp(e) {
	var t = bs(e.target);
	if (t !== null) {
		var a = Wl(t);
		if (a !== null) {
			if (((t = a.tag), t === 13)) {
				if (((t = Ff(a)), t !== null)) {
					(e.blockedOn = t),
						Qu(e.priority, () => {
							nf(a);
						});
					return;
				}
			} else if (t === 31) {
				if (((t = Wf(a)), t !== null)) {
					(e.blockedOn = t),
						Qu(e.priority, () => {
							nf(a);
						});
					return;
				}
			} else if (t === 3 && a.stateNode.current.memoizedState.isDehydrated) {
				e.blockedOn = a.tag === 3 ? a.stateNode.containerInfo : null;
				return;
			}
		}
	}
	e.blockedOn = null;
}
function Wn(e) {
	if (e.blockedOn !== null) return !1;
	for (var t = e.targetContainers; 0 < t.length; ) {
		var a = uo(e.nativeEvent);
		if (a === null) {
			a = e.nativeEvent;
			var s = new a.constructor(a.type, a);
			(Ar = s), a.target.dispatchEvent(s), (Ar = null);
		} else return (t = Ks(a)), t !== null && Rp(t), (e.blockedOn = a), !1;
		t.shift();
	}
	return !0;
}
function rf(e, t, a) {
	Wn(e) && a.delete(t);
}
function uy() {
	(fo = !1),
		Oa !== null && Wn(Oa) && (Oa = null),
		Da !== null && Wn(Da) && (Da = null),
		Ma !== null && Wn(Ma) && (Ma = null),
		Kl.forEach(rf),
		Jl.forEach(rf);
}
function An(e, t) {
	e.blockedOn === t &&
		((e.blockedOn = null),
		fo ||
			((fo = !0),
			Oe.unstable_scheduleCallback(Oe.unstable_NormalPriority, uy)));
}
var Rn = null;
function of(e) {
	Rn !== e &&
		((Rn = e),
		Oe.unstable_scheduleCallback(Oe.unstable_NormalPriority, () => {
			Rn === e && (Rn = null);
			for (var t = 0; t < e.length; t += 3) {
				var a = e[t],
					s = e[t + 1],
					n = e[t + 2];
				if (typeof s != "function") {
					if (ju(s || a) === null) continue;
					break;
				}
				var i = Ks(a);
				i !== null &&
					(e.splice(t, 3),
					(t -= 3),
					Xr(i, { pending: !0, data: n, method: a.method, action: s }, s, n));
			}
		}));
}
function Xs(e) {
	function t(o) {
		return An(o, e);
	}
	Oa !== null && An(Oa, e),
		Da !== null && An(Da, e),
		Ma !== null && An(Ma, e),
		Kl.forEach(t),
		Jl.forEach(t);
	for (var a = 0; a < ya.length; a++) {
		var s = ya[a];
		s.blockedOn === e && (s.blockedOn = null);
	}
	for (; 0 < ya.length && ((a = ya[0]), a.blockedOn === null); )
		Dp(a), a.blockedOn === null && ya.shift();
	if (((a = (e.ownerDocument || e).$$reactFormReplay), a != null))
		for (s = 0; s < a.length; s += 3) {
			var n = a[s],
				i = a[s + 1],
				c = n[We] || null;
			if (typeof i == "function") c || of(a);
			else if (c) {
				var r = null;
				if (i && i.hasAttribute("formAction")) {
					if (((n = i), (c = i[We] || null))) r = c.formAction;
					else if (ju(n) !== null) continue;
				} else r = c.action;
				typeof r == "function" ? (a[s + 1] = r) : (a.splice(s, 3), (s -= 3)),
					of(a);
			}
		}
}
function Mp() {
	function e(i) {
		i.canIntercept &&
			i.info === "react-transition" &&
			i.intercept({
				handler: () => new Promise((c) => (n = c)),
				focusReset: "manual",
				scroll: "manual",
			});
	}
	function t() {
		n !== null && (n(), (n = null)), s || setTimeout(a, 20);
	}
	function a() {
		if (!s && !navigation.transition) {
			var i = navigation.currentEntry;
			i &&
				i.url != null &&
				navigation.navigate(i.url, {
					state: i.getState(),
					info: "react-transition",
					history: "replace",
				});
		}
	}
	if (typeof navigation == "object") {
		var s = !1,
			n = null;
		return (
			navigation.addEventListener("navigate", e),
			navigation.addEventListener("navigatesuccess", t),
			navigation.addEventListener("navigateerror", t),
			setTimeout(a, 100),
			() => {
				(s = !0),
					navigation.removeEventListener("navigate", e),
					navigation.removeEventListener("navigatesuccess", t),
					navigation.removeEventListener("navigateerror", t),
					n !== null && (n(), (n = null));
			}
		);
	}
}
function Nu(e) {
	this._internalRoot = e;
}
Ii.prototype.render = Nu.prototype.render = function (e) {
	var t = this._internalRoot;
	if (t === null) throw Error(A(409));
	var a = t.current,
		s = ct();
	Ap(a, s, e, t, null, null);
};
Ii.prototype.unmount = Nu.prototype.unmount = function () {
	var e = this._internalRoot;
	if (e !== null) {
		this._internalRoot = null;
		var t = e.containerInfo;
		Ap(e.current, 2, null, e, null, null), Fi(), (t[$s] = null);
	}
};
function Ii(e) {
	this._internalRoot = e;
}
Ii.prototype.unstable_scheduleHydration = (e) => {
	if (e) {
		var t = rm();
		e = { blockedOn: null, target: e, priority: t };
		for (var a = 0; a < ya.length && t !== 0 && t < ya[a].priority; a++);
		ya.splice(a, 0, e), a === 0 && Dp(e);
	}
};
var uf = Kf.version;
if (uf !== "19.2.8") throw Error(A(527, uf, "19.2.8"));
te.findDOMNode = (e) => {
	var t = e._reactInternals;
	if (t === void 0)
		throw typeof e.render == "function"
			? Error(A(188))
			: ((e = Object.keys(e).join(",")), Error(A(268, e)));
	return (
		(e = Hx(t)),
		(e = e !== null ? Pf(e) : null),
		(e = e === null ? null : e.stateNode),
		e
	);
};
var dy = {
	bundleType: 0,
	version: "19.2.8",
	rendererPackageName: "react-dom",
	currentDispatcherRef: G,
	reconcilerVersion: "19.2.8",
};
if (typeof __REACT_DEVTOOLS_GLOBAL_HOOK__ < "u") {
	var On = __REACT_DEVTOOLS_GLOBAL_HOOK__;
	if (!On.isDisabled && On.supportsFiber)
		try {
			(Pl = On.inject(dy)), (nt = On);
		} catch {}
}
Li.createRoot = (e, t) => {
	if (!Jf(e)) throw Error(A(299));
	var a = !1,
		s = "",
		n = wh,
		i = Eh,
		c = Ch;
	return (
		t != null &&
			(t.unstable_strictMode === !0 && (a = !0),
			t.identifierPrefix !== void 0 && (s = t.identifierPrefix),
			t.onUncaughtError !== void 0 && (n = t.onUncaughtError),
			t.onCaughtError !== void 0 && (i = t.onCaughtError),
			t.onRecoverableError !== void 0 && (c = t.onRecoverableError)),
		(t = Tp(e, 1, !1, null, null, a, s, null, n, i, c, Mp)),
		(e[$s] = t.current),
		xu(e),
		new Nu(t)
	);
};
Li.hydrateRoot = (e, t, a) => {
	if (!Jf(e)) throw Error(A(299));
	var s = !1,
		n = "",
		i = wh,
		c = Eh,
		r = Ch,
		o = null;
	return (
		a != null &&
			(a.unstable_strictMode === !0 && (s = !0),
			a.identifierPrefix !== void 0 && (n = a.identifierPrefix),
			a.onUncaughtError !== void 0 && (i = a.onUncaughtError),
			a.onCaughtError !== void 0 && (c = a.onCaughtError),
			a.onRecoverableError !== void 0 && (r = a.onRecoverableError),
			a.formState !== void 0 && (o = a.formState)),
		(t = Tp(e, 1, !0, t, a ?? null, s, n, o, i, c, r, Mp)),
		(t.context = _p(null)),
		(a = t.current),
		(s = ct()),
		(s = Ro(s)),
		(n = Ta(s)),
		(n.callback = null),
		_a(a, n, s),
		(a = s),
		(t.current.lanes = a),
		en(t, a),
		Yt(t),
		(e[$s] = t.current),
		xu(e),
		new Ii(t)
	);
};
Li.version = "19.2.8";
function zp() {
	if (
		!(
			typeof __REACT_DEVTOOLS_GLOBAL_HOOK__ > "u" ||
			typeof __REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE != "function"
		)
	)
		try {
			__REACT_DEVTOOLS_GLOBAL_HOOK__.checkDCE(zp);
		} catch (e) {
			console.error(e);
		}
}
zp(), (Gf.exports = Li);
var fy = Gf.exports; /**
 * react-router v7.18.2
 *
 * Copyright (c) Remix Software Inc.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE.md file in the root directory of this source tree.
 *
 * @license MIT
 */
var Su = /^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i,
	Up = /^[\\/]{2}/;
function my(e, t) {
	return t + e.replace(/\\/g, "/");
}
var df = "popstate";
function ff(e) {
	return (
		typeof e == "object" &&
		e != null &&
		"pathname" in e &&
		"search" in e &&
		"hash" in e &&
		"state" in e &&
		"key" in e
	);
}
function hy(e = {}) {
	function t(s, n) {
		var u;
		const i = (u = n.state) == null ? void 0 : u.masked,
			{ pathname: c, search: r, hash: o } = i || s.location;
		return mo(
			"",
			{ pathname: c, search: r, hash: o },
			(n.state && n.state.usr) || null,
			(n.state && n.state.key) || "default",
			i
				? {
						pathname: s.location.pathname,
						search: s.location.search,
						hash: s.location.hash,
					}
				: void 0,
		);
	}
	function a(s, n) {
		return typeof n == "string" ? n : Fl(n);
	}
	return xy(t, a, null, e);
}
function ye(e, t) {
	if (e === !1 || e === null || typeof e > "u") throw new Error(t);
}
function Et(e, t) {
	if (!e) {
		typeof console < "u" && console.warn(t);
		try {
			throw new Error(t);
		} catch {}
	}
}
function py() {
	return Math.random().toString(36).substring(2, 10);
}
function mf(e, t) {
	return {
		usr: e.state,
		key: e.key,
		idx: t,
		masked: e.mask
			? { pathname: e.pathname, search: e.search, hash: e.hash }
			: void 0,
	};
}
function mo(e, t, a = null, s, n) {
	return {
		pathname: typeof e == "string" ? e : e.pathname,
		search: "",
		hash: "",
		...(typeof t == "string" ? el(t) : t),
		state: a,
		key: (t && t.key) || s || py(),
		mask: n,
	};
}
function Fl({ pathname: e = "/", search: t = "", hash: a = "" }) {
	return (
		t && t !== "?" && (e += t.charAt(0) === "?" ? t : "?" + t),
		a && a !== "#" && (e += a.charAt(0) === "#" ? a : "#" + a),
		e
	);
}
function el(e) {
	const t = {};
	if (e) {
		const a = e.indexOf("#");
		a >= 0 && ((t.hash = e.substring(a)), (e = e.substring(0, a)));
		const s = e.indexOf("?");
		s >= 0 && ((t.search = e.substring(s)), (e = e.substring(0, s))),
			e && (t.pathname = e);
	}
	return t;
}
function xy(e, t, a, s = {}) {
	let { window: n = document.defaultView, v5Compat: i = !1 } = s,
		c = n.history,
		r = "POP",
		o = null,
		u = h();
	u == null && ((u = 0), c.replaceState({ ...c.state, idx: u }, ""));
	function h() {
		return (c.state || { idx: null }).idx;
	}
	function m() {
		r = "POP";
		const j = h(),
			d = j == null ? null : j - u;
		(u = j), o && o({ action: r, location: E.location, delta: d });
	}
	function x(j, d) {
		r = "PUSH";
		const p = ff(j) ? j : mo(E.location, j, d);
		u = h() + 1;
		const b = mf(p, u),
			v = E.createHref(p.mask || p);
		try {
			c.pushState(b, "", v);
		} catch (R) {
			if (R instanceof DOMException && R.name === "DataCloneError") throw R;
			n.location.assign(v);
		}
		i && o && o({ action: r, location: E.location, delta: 1 });
	}
	function g(j, d) {
		r = "REPLACE";
		const p = ff(j) ? j : mo(E.location, j, d);
		u = h();
		const b = mf(p, u),
			v = E.createHref(p.mask || p);
		c.replaceState(b, "", v),
			i && o && o({ action: r, location: E.location, delta: 0 });
	}
	function N(j) {
		return gy(n, j);
	}
	const E = {
		get action() {
			return r;
		},
		get location() {
			return e(n, c);
		},
		listen(j) {
			if (o) throw new Error("A history only accepts one active listener");
			return (
				n.addEventListener(df, m),
				(o = j),
				() => {
					n.removeEventListener(df, m), (o = null);
				}
			);
		},
		createHref(j) {
			return t(n, j);
		},
		createURL: N,
		encodeLocation(j) {
			const d = N(j);
			return { pathname: d.pathname, search: d.search, hash: d.hash };
		},
		push: x,
		replace: g,
		go(j) {
			return c.go(j);
		},
	};
	return E;
}
function gy(e, t, a = !1) {
	let s = "http://localhost";
	e && (s = e.location.origin !== "null" ? e.location.origin : e.location.href),
		ye(s, "No window.location.(origin|href) available to create URL");
	let n = typeof t == "string" ? t : Fl(t);
	return (
		(n = n.replace(/ $/, "%20")), !a && Up.test(n) && (n = s + n), new URL(n, s)
	);
}
function Lp(e, t, a = "/") {
	return by(e, t, a, !1);
}
function by(e, t, a, s, n) {
	const i = typeof t == "string" ? el(t) : t,
		c = ca(i.pathname || "/", a);
	if (c == null) return null;
	let r = yy(e),
		o = null,
		u = Ry(c);
	for (let h = 0; o == null && h < r.length; ++h) o = Ay(r[h], u, s);
	return o;
}
function yy(e) {
	const t = kp(e);
	return vy(t), t;
}
function kp(e, t = [], a = [], s = "", n = !1) {
	const i = (c, r, o = n, u) => {
		const h = {
			relativePath: u === void 0 ? c.path || "" : u,
			caseSensitive: c.caseSensitive === !0,
			childrenIndex: r,
			route: c,
		};
		if (h.relativePath.startsWith("/")) {
			if (!h.relativePath.startsWith(s) && o) return;
			ye(
				h.relativePath.startsWith(s),
				`Absolute route path "${h.relativePath}" nested under path "${s}" is not valid. An absolute child route path must start with the combined path of all its parent routes.`,
			),
				(h.relativePath = h.relativePath.slice(s.length));
		}
		const m = At([s, h.relativePath]),
			x = a.concat(h);
		c.children &&
			c.children.length > 0 &&
			(ye(
				c.index !== !0,
				`Index routes must not have child routes. Please remove all child routes from route path "${m}".`,
			),
			kp(c.children, t, x, m, o)),
			!(c.path == null && !c.index) &&
				t.push({
					path: m,
					score: Ty(m, c.index),
					routesMeta: x.map((g, N) => {
						const [E, j] = Hp(
							g.relativePath,
							g.caseSensitive,
							N === x.length - 1,
						);
						return { ...g, matcher: E, compiledParams: j };
					}),
				});
	};
	return (
		e.forEach((c, r) => {
			var o;
			if (c.path === "" || !((o = c.path) != null && o.includes("?"))) i(c, r);
			else for (const u of Bp(c.path)) i(c, r, !0, u);
		}),
		t
	);
}
function Bp(e) {
	const t = e.split("/");
	if (t.length === 0) return [];
	const [a, ...s] = t,
		n = a.endsWith("?"),
		i = a.replace(/\?$/, "");
	if (s.length === 0) return n ? [i, ""] : [i];
	const c = Bp(s.join("/")),
		r = [];
	return (
		r.push(...c.map((o) => (o === "" ? i : [i, o].join("/")))),
		n && r.push(...c),
		r.map((o) => (e.startsWith("/") && o === "" ? "/" : o))
	);
}
function vy(e) {
	e.sort((t, a) =>
		t.score !== a.score
			? a.score - t.score
			: _y(
					t.routesMeta.map((s) => s.childrenIndex),
					a.routesMeta.map((s) => s.childrenIndex),
				),
	);
}
var jy = /^:[\w-]+$/,
	Ny = 3,
	Sy = 2,
	wy = 1,
	Ey = 10,
	Cy = -2,
	hf = (e) => e === "*";
function Ty(e, t) {
	let a = e.split("/"),
		s = a.length;
	return (
		a.some(hf) && (s += Cy),
		t && (s += Sy),
		a
			.filter((n) => !hf(n))
			.reduce((n, i) => n + (jy.test(i) ? Ny : i === "" ? wy : Ey), s)
	);
}
function _y(e, t) {
	return e.length === t.length && e.slice(0, -1).every((s, n) => s === t[n])
		? e[e.length - 1] - t[t.length - 1]
		: 0;
}
function Ay(e, t, a = !1) {
	let { routesMeta: s } = e,
		n = {},
		i = "/",
		c = [];
	for (let r = 0; r < s.length; ++r) {
		let o = s[r],
			u = r === s.length - 1,
			h = i === "/" ? t : t.slice(i.length) || "/",
			m = { path: o.relativePath, caseSensitive: o.caseSensitive, end: u },
			x =
				o.matcher && o.compiledParams
					? qp(m, h, o.matcher, o.compiledParams)
					: Mi(m, h),
			g = o.route;
		if (
			(!x &&
				u &&
				a &&
				!s[s.length - 1].route.index &&
				(x = Mi(
					{ path: o.relativePath, caseSensitive: o.caseSensitive, end: !1 },
					h,
				)),
			!x)
		)
			return null;
		Object.assign(n, x.params),
			c.push({
				params: n,
				pathname: At([i, x.pathname]),
				pathnameBase: My(At([i, x.pathnameBase])),
				route: g,
			}),
			x.pathnameBase !== "/" && (i = At([i, x.pathnameBase]));
	}
	return c;
}
function Mi(e, t) {
	typeof e == "string" && (e = { path: e, caseSensitive: !1, end: !0 });
	const [a, s] = Hp(e.path, e.caseSensitive, e.end);
	return qp(e, t, a, s);
}
function qp(e, t, a, s) {
	const n = t.match(a);
	if (!n) return null;
	let i = n[0],
		c = i.replace(/(.)\/+$/, "$1"),
		r = n.slice(1);
	return {
		params: s.reduce((u, { paramName: h, isOptional: m }, x) => {
			if (h === "*") {
				const N = r[x] || "";
				c = i.slice(0, i.length - N.length).replace(/(.)\/+$/, "$1");
			}
			const g = r[x];
			return (
				m && !g ? (u[h] = void 0) : (u[h] = (g || "").replace(/%2F/g, "/")), u
			);
		}, {}),
		pathname: i,
		pathnameBase: c,
		pattern: e,
	};
}
function Hp(e, t = !1, a = !0) {
	Et(
		e === "*" || !e.endsWith("*") || e.endsWith("/*"),
		`Route path "${e}" will be treated as if it were "${e.replace(/\*$/, "/*")}" because the \`*\` character must always follow a \`/\` in the pattern. To get rid of this warning, please change the route path to "${e.replace(/\*$/, "/*")}".`,
	);
	let s = [],
		n =
			"^" +
			e
				.replace(/\/*\*?$/, "")
				.replace(/^\/*/, "/")
				.replace(/[\\.*+^${}|()[\]]/g, "\\$&")
				.replace(/\/:([\w-]+)(\?)?/g, (c, r, o, u, h) => {
					if ((s.push({ paramName: r, isOptional: o != null }), o)) {
						const m = h.charAt(u + c.length);
						return m && m !== "/" ? "/([^\\/]*)" : "(?:/([^\\/]*))?";
					}
					return "/([^\\/]+)";
				})
				.replace(/\/([\w-]+)\?(\/|$)/g, "(/$1)?$2");
	return (
		e.endsWith("*")
			? (s.push({ paramName: "*" }),
				(n += e === "*" || e === "/*" ? "(.*)$" : "(?:\\/(.+)|\\/*)$"))
			: a
				? (n += "\\/*$")
				: e !== "" && e !== "/" && (n += "(?:(?=\\/|$))"),
		[new RegExp(n, t ? void 0 : "i"), s]
	);
}
function Ry(e) {
	try {
		return e
			.split("/")
			.map((t) => decodeURIComponent(t).replace(/\//g, "%2F"))
			.join("/");
	} catch (t) {
		return (
			Et(
				!1,
				`The URL path "${e}" could not be decoded because it is a malformed URL segment. This is probably due to a bad percent encoding (${t}).`,
			),
			e
		);
	}
}
function ca(e, t) {
	if (t === "/") return e;
	if (!e.toLowerCase().startsWith(t.toLowerCase())) return null;
	const a = t.endsWith("/") ? t.length - 1 : t.length,
		s = e.charAt(a);
	return s && s !== "/" ? null : e.slice(a) || "/";
}
function Oy(e, t = "/") {
	let {
			pathname: a,
			search: s = "",
			hash: n = "",
		} = typeof e == "string" ? el(e) : e,
		i;
	return (
		a
			? ((a = Yp(a)),
				a.startsWith("/") ? (i = pf(a.substring(1), "/")) : (i = pf(a, t)))
			: (i = t),
		{ pathname: i, search: zy(s), hash: Uy(n) }
	);
}
function pf(e, t) {
	const a = zi(t).split("/");
	return (
		e.split("/").forEach((n) => {
			n === ".." ? a.length > 1 && a.pop() : n !== "." && a.push(n);
		}),
		a.length > 1 ? a.join("/") : "/"
	);
}
function ir(e, t, a, s) {
	return `Cannot include a '${e}' character in a manually specified \`to.${t}\` field [${JSON.stringify(s)}].  Please separate it out to the \`to.${a}\` field. Alternatively you may provide the full path as a string in <Link to="..."> and the router will parse it for you.`;
}
function Dy(e) {
	return e.filter(
		(t, a) => a === 0 || (t.route.path && t.route.path.length > 0),
	);
}
function wu(e) {
	const t = Dy(e);
	return t.map((a, s) => (s === t.length - 1 ? a.pathname : a.pathnameBase));
}
function ec(e, t, a, s = !1) {
	let n;
	typeof e == "string"
		? (n = el(e))
		: ((n = { ...e }),
			ye(
				!n.pathname || !n.pathname.includes("?"),
				ir("?", "pathname", "search", n),
			),
			ye(
				!n.pathname || !n.pathname.includes("#"),
				ir("#", "pathname", "hash", n),
			),
			ye(!n.search || !n.search.includes("#"), ir("#", "search", "hash", n)));
	let i = e === "" || n.pathname === "",
		c = i ? "/" : n.pathname,
		r;
	if (c == null) r = a;
	else {
		let m = t.length - 1;
		if (!s && c.startsWith("..")) {
			const x = c.split("/");
			for (; x[0] === ".."; ) x.shift(), (m -= 1);
			n.pathname = x.join("/");
		}
		r = m >= 0 ? t[m] : "/";
	}
	const o = Oy(n, r),
		u = c && c !== "/" && c.endsWith("/"),
		h = (i || c === ".") && a.endsWith("/");
	return !o.pathname.endsWith("/") && (u || h) && (o.pathname += "/"), o;
}
var Yp = (e) => e.replace(/[\\/]{2,}/g, "/"),
	At = (e) => Yp(e.join("/")),
	zi = (e) => e.replace(/\/+$/, ""),
	My = (e) => zi(e).replace(/^\/*/, "/"),
	zy = (e) => (!e || e === "?" ? "" : e.startsWith("?") ? e : "?" + e),
	Uy = (e) => (!e || e === "#" ? "" : e.startsWith("#") ? e : "#" + e),
	Ly = class {
		constructor(e, t, a, s = !1) {
			(this.status = e),
				(this.statusText = t || ""),
				(this.internal = s),
				a instanceof Error
					? ((this.data = a.toString()), (this.error = a))
					: (this.data = a);
		}
	};
function ky(e) {
	return (
		e != null &&
		typeof e.status == "number" &&
		typeof e.statusText == "string" &&
		typeof e.internal == "boolean" &&
		"data" in e
	);
}
function By(e) {
	const t = e.map((a) => a.route.path).filter(Boolean);
	return At(t) || "/";
}
var Gp =
	typeof window < "u" &&
	typeof window.document < "u" &&
	typeof window.document.createElement < "u";
function Vp(e, t) {
	let a = e;
	if (typeof a != "string" || !Su.test(a))
		return { absoluteURL: void 0, isExternal: !1, to: a };
	let s = a,
		n = !1;
	if (Gp)
		try {
			const i = new URL(window.location.href),
				c = Up.test(a) ? new URL(my(a, i.protocol)) : new URL(a),
				r = ca(c.pathname, t);
			c.origin === i.origin && r != null
				? (a = r + c.search + c.hash)
				: (n = !0);
		} catch {
			Et(
				!1,
				`<Link to="${a}"> contains an invalid URL which will probably break when clicked - please update to a valid URL path.`,
			);
		}
	return { absoluteURL: s, isExternal: n, to: a };
}
Object.getOwnPropertyNames(Object.prototype).sort().join("\0");
var Qp = ["POST", "PUT", "PATCH", "DELETE"];
new Set(Qp);
var qy = ["GET", ...Qp];
new Set(qy);
var Hy = [
	"about:",
	"blob:",
	"chrome:",
	"chrome-untrusted:",
	"content:",
	"data:",
	"devtools:",
	"file:",
	"filesystem:",
	"javascript:",
];
function Yy(e) {
	try {
		return Hy.includes(new URL(e).protocol);
	} catch {
		return !1;
	}
}
var tl = f.createContext(null);
tl.displayName = "DataRouter";
var tc = f.createContext(null);
tc.displayName = "DataRouterState";
var Xp = f.createContext(!1);
function Gy() {
	return f.useContext(Xp);
}
var Zp = f.createContext({ isTransitioning: !1 });
Zp.displayName = "ViewTransition";
var Vy = f.createContext(new Map());
Vy.displayName = "Fetchers";
var Qy = f.createContext(null);
Qy.displayName = "Await";
var ut = f.createContext(null);
ut.displayName = "Navigation";
var un = f.createContext(null);
un.displayName = "Location";
var Gt = f.createContext({ outlet: null, matches: [], isDataRoute: !1 });
Gt.displayName = "Route";
var Eu = f.createContext(null);
Eu.displayName = "RouteError";
var $p = "REACT_ROUTER_ERROR",
	Xy = "REDIRECT",
	Zy = "ROUTE_ERROR_RESPONSE";
function $y(e) {
	if (e.startsWith(`${$p}:${Xy}:{`))
		try {
			const t = JSON.parse(e.slice(28));
			if (
				typeof t == "object" &&
				t &&
				typeof t.status == "number" &&
				typeof t.statusText == "string" &&
				typeof t.location == "string" &&
				typeof t.reloadDocument == "boolean" &&
				typeof t.replace == "boolean"
			)
				return t;
		} catch {}
}
function Ky(e) {
	if (e.startsWith(`${$p}:${Zy}:{`))
		try {
			const t = JSON.parse(e.slice(40));
			if (
				typeof t == "object" &&
				t &&
				typeof t.status == "number" &&
				typeof t.statusText == "string"
			)
				return new Ly(t.status, t.statusText, t.data);
		} catch {}
}
function Jy(e, { relative: t } = {}) {
	ye(
		al(),
		"useHref() may be used only in the context of a <Router> component.",
	);
	let { basename: a, navigator: s } = f.useContext(ut),
		{ hash: n, pathname: i, search: c } = dn(e, { relative: t }),
		r = i;
	return (
		a !== "/" && (r = i === "/" ? a : At([a, i])),
		s.createHref({ pathname: r, search: c, hash: n })
	);
}
function al() {
	return f.useContext(un) != null;
}
function dt() {
	return (
		ye(
			al(),
			"useLocation() may be used only in the context of a <Router> component.",
		),
		f.useContext(un).location
	);
}
var Kp =
	"You should call navigate() in a React.useEffect(), not when your component is first rendered.";
function Jp(e) {
	f.useContext(ut).static || f.useLayoutEffect(e);
}
function ac() {
	const { isDataRoute: e } = f.useContext(Gt);
	return e ? rv() : Fy();
}
function Fy() {
	ye(
		al(),
		"useNavigate() may be used only in the context of a <Router> component.",
	);
	const e = f.useContext(tl),
		{ basename: t, navigator: a } = f.useContext(ut),
		{ matches: s } = f.useContext(Gt),
		{ pathname: n } = dt(),
		i = JSON.stringify(wu(s)),
		c = f.useRef(!1);
	return (
		Jp(() => {
			c.current = !0;
		}),
		f.useCallback(
			(o, u = {}) => {
				if ((Et(c.current, Kp), !c.current)) return;
				if (typeof o == "number") {
					a.go(o);
					return;
				}
				const h = ec(o, JSON.parse(i), n, u.relative === "path");
				e == null &&
					t !== "/" &&
					(h.pathname = h.pathname === "/" ? t : At([t, h.pathname])),
					(u.replace ? a.replace : a.push)(h, u.state, u);
			},
			[t, a, i, n, e],
		)
	);
}
f.createContext(null);
function dn(e, { relative: t } = {}) {
	const { matches: a } = f.useContext(Gt),
		{ pathname: s } = dt(),
		n = JSON.stringify(wu(a));
	return f.useMemo(() => ec(e, JSON.parse(n), s, t === "path"), [e, n, s, t]);
}
function Wy(e, t) {
	return Fp(e, t);
}
function Fp(e, t, a) {
	var j;
	ye(
		al(),
		"useRoutes() may be used only in the context of a <Router> component.",
	);
	const { navigator: s } = f.useContext(ut),
		{ matches: n } = f.useContext(Gt),
		i = n[n.length - 1],
		c = i ? i.params : {},
		r = i ? i.pathname : "/",
		o = i ? i.pathnameBase : "/",
		u = i && i.route;
	{
		const d = (u && u.path) || "";
		Pp(
			r,
			!u || d.endsWith("*") || d.endsWith("*?"),
			`You rendered descendant <Routes> (or called \`useRoutes()\`) at "${r}" (under <Route path="${d}">) but the parent route path has no trailing "*". This means if you navigate deeper, the parent won't match anymore and therefore the child routes will never render.

Please change the parent <Route path="${d}"> to <Route path="${d === "/" ? "*" : `${d}/*`}">.`,
		);
	}
	let h = dt(),
		m;
	if (t) {
		const d = typeof t == "string" ? el(t) : t;
		ye(
			o === "/" || ((j = d.pathname) == null ? void 0 : j.startsWith(o)),
			`When overriding the location using \`<Routes location>\` or \`useRoutes(routes, location)\`, the location pathname must begin with the portion of the URL pathname that was matched by all parent routes. The current pathname base is "${o}" but pathname "${d.pathname}" was given in the \`location\` prop.`,
		),
			(m = d);
	} else m = h;
	let x = m.pathname || "/",
		g = x;
	if (o !== "/") {
		const d = o.replace(/^\//, "").split("/");
		g = "/" + x.replace(/^\//, "").split("/").slice(d.length).join("/");
	}
	const N =
		a && a.state.matches.length
			? a.state.matches.map((d) =>
					Object.assign(d, { route: a.manifest[d.route.id] || d.route }),
				)
			: Lp(e, { pathname: g });
	Et(
		u || N != null,
		`No routes matched location "${m.pathname}${m.search}${m.hash}" `,
	),
		Et(
			N == null ||
				N[N.length - 1].route.element !== void 0 ||
				N[N.length - 1].route.Component !== void 0 ||
				N[N.length - 1].route.lazy !== void 0,
			`Matched leaf route at location "${m.pathname}${m.search}${m.hash}" does not have an element or Component. This means it will render an <Outlet /> with a null value by default resulting in an "empty" page.`,
		);
	const E = av(
		N &&
			N.map((d) =>
				Object.assign({}, d, {
					params: Object.assign({}, c, d.params),
					pathname: At([
						o,
						s.encodeLocation
							? s.encodeLocation(
									d.pathname
										.replace(/%/g, "%25")
										.replace(/\?/g, "%3F")
										.replace(/#/g, "%23"),
								).pathname
							: d.pathname,
					]),
					pathnameBase:
						d.pathnameBase === "/"
							? o
							: At([
									o,
									s.encodeLocation
										? s.encodeLocation(
												d.pathnameBase
													.replace(/%/g, "%25")
													.replace(/\?/g, "%3F")
													.replace(/#/g, "%23"),
											).pathname
										: d.pathnameBase,
								]),
				}),
			),
		n,
		a,
	);
	return t && E
		? f.createElement(
				un.Provider,
				{
					value: {
						location: {
							pathname: "/",
							search: "",
							hash: "",
							state: null,
							key: "default",
							mask: void 0,
							...m,
						},
						navigationType: "POP",
					},
				},
				E,
			)
		: E;
}
function Py() {
	let e = cv(),
		t = ky(e)
			? `${e.status} ${e.statusText}`
			: e instanceof Error
				? e.message
				: JSON.stringify(e),
		a = e instanceof Error ? e.stack : null,
		s = "rgba(200,200,200, 0.5)",
		n = { padding: "0.5rem", backgroundColor: s },
		i = { padding: "2px 4px", backgroundColor: s },
		c = null;
	return (
		console.error("Error handled by React Router default ErrorBoundary:", e),
		(c = f.createElement(
			f.Fragment,
			null,
			f.createElement("p", null, "💿 Hey developer 👋"),
			f.createElement(
				"p",
				null,
				"You can provide a way better UX than this when your app throws errors by providing your own ",
				f.createElement("code", { style: i }, "ErrorBoundary"),
				" or",
				" ",
				f.createElement("code", { style: i }, "errorElement"),
				" prop on your route.",
			),
		)),
		f.createElement(
			f.Fragment,
			null,
			f.createElement("h2", null, "Unexpected Application Error!"),
			f.createElement("h3", { style: { fontStyle: "italic" } }, t),
			a ? f.createElement("pre", { style: n }, a) : null,
			c,
		)
	);
}
var Iy = f.createElement(Py, null),
	Wp = class extends f.Component {
		constructor(e) {
			super(e),
				(this.state = {
					location: e.location,
					revalidation: e.revalidation,
					error: e.error,
				});
		}
		static getDerivedStateFromError(e) {
			return { error: e };
		}
		static getDerivedStateFromProps(e, t) {
			return t.location !== e.location ||
				(t.revalidation !== "idle" && e.revalidation === "idle")
				? { error: e.error, location: e.location, revalidation: e.revalidation }
				: {
						error: e.error !== void 0 ? e.error : t.error,
						location: t.location,
						revalidation: e.revalidation || t.revalidation,
					};
		}
		componentDidCatch(e, t) {
			this.props.onError
				? this.props.onError(e, t)
				: console.error(
						"React Router caught the following error during render",
						e,
					);
		}
		render() {
			let e = this.state.error;
			if (
				this.context &&
				typeof e == "object" &&
				e &&
				"digest" in e &&
				typeof e.digest == "string"
			) {
				const a = Ky(e.digest);
				a && (e = a);
			}
			const t =
				e !== void 0
					? f.createElement(
							Gt.Provider,
							{ value: this.props.routeContext },
							f.createElement(Eu.Provider, {
								value: e,
								children: this.props.component,
							}),
						)
					: this.props.children;
			return this.context ? f.createElement(ev, { error: e }, t) : t;
		}
	};
Wp.contextType = Xp;
var cr = new WeakMap();
function ev({ children: e, error: t }) {
	const { basename: a } = f.useContext(ut);
	if (
		typeof t == "object" &&
		t &&
		"digest" in t &&
		typeof t.digest == "string"
	) {
		const s = $y(t.digest);
		if (s) {
			const n = cr.get(t);
			if (n) throw n;
			const i = Vp(s.location, a),
				c = i.absoluteURL || i.to;
			if (Yy(c)) throw new Error("Invalid redirect location");
			if (Gp && !cr.get(t))
				if (i.isExternal || s.reloadDocument) window.location.href = c;
				else {
					const r = Promise.resolve().then(() =>
						window.__reactRouterDataRouter.navigate(i.to, {
							replace: s.replace,
						}),
					);
					throw (cr.set(t, r), r);
				}
			return f.createElement("meta", {
				httpEquiv: "refresh",
				content: `0;url=${c}`,
			});
		}
	}
	return e;
}
function tv({ routeContext: e, match: t, children: a }) {
	const s = f.useContext(tl);
	return (
		s &&
			s.static &&
			s.staticContext &&
			(t.route.errorElement || t.route.ErrorBoundary) &&
			(s.staticContext._deepestRenderedBoundaryId = t.route.id),
		f.createElement(Gt.Provider, { value: e }, a)
	);
}
function av(e, t = [], a) {
	const s = a == null ? void 0 : a.state;
	if (e == null) {
		if (!s) return null;
		if (s.errors) e = s.matches;
		else if (t.length === 0 && !s.initialized && s.matches.length > 0)
			e = s.matches;
		else return null;
	}
	let n = e,
		i = s == null ? void 0 : s.errors;
	if (i != null) {
		const h = n.findIndex(
			(m) => m.route.id && (i == null ? void 0 : i[m.route.id]) !== void 0,
		);
		ye(
			h >= 0,
			`Could not find a matching route for errors on route IDs: ${Object.keys(i).join(",")}`,
		),
			(n = n.slice(0, Math.min(n.length, h + 1)));
	}
	let c = !1,
		r = -1;
	if (a && s) {
		c = s.renderFallback;
		for (let h = 0; h < n.length; h++) {
			const m = n[h];
			if (
				((m.route.HydrateFallback || m.route.hydrateFallbackElement) && (r = h),
				m.route.id)
			) {
				const { loaderData: x, errors: g } = s,
					N =
						m.route.loader &&
						!Object.hasOwn(x, m.route.id) &&
						(!g || g[m.route.id] === void 0);
				if (m.route.lazy || N) {
					a.isStatic && (c = !0),
						r >= 0 ? (n = n.slice(0, r + 1)) : (n = [n[0]]);
					break;
				}
			}
		}
	}
	const o = a == null ? void 0 : a.onError,
		u =
			s && o
				? (h, m) => {
						var x, g;
						o(h, {
							location: s.location,
							params:
								((g = (x = s.matches) == null ? void 0 : x[0]) == null
									? void 0
									: g.params) ?? {},
							pattern: By(s.matches),
							errorInfo: m,
						});
					}
				: void 0;
	return n.reduceRight((h, m, x) => {
		let g,
			N = !1,
			E = null,
			j = null;
		s &&
			((g = i && m.route.id ? i[m.route.id] : void 0),
			(E = m.route.errorElement || Iy),
			c &&
				(r < 0 && x === 0
					? (Pp(
							"route-fallback",
							!1,
							"No `HydrateFallback` element provided to render during initial hydration",
						),
						(N = !0),
						(j = null))
					: r === x &&
						((N = !0), (j = m.route.hydrateFallbackElement || null))));
		const d = t.concat(n.slice(0, x + 1)),
			p = () => {
				let b;
				return (
					g
						? (b = E)
						: N
							? (b = j)
							: m.route.Component
								? (b = f.createElement(m.route.Component, null))
								: m.route.element
									? (b = m.route.element)
									: (b = h),
					f.createElement(tv, {
						match: m,
						routeContext: { outlet: h, matches: d, isDataRoute: s != null },
						children: b,
					})
				);
			};
		return s && (m.route.ErrorBoundary || m.route.errorElement || x === 0)
			? f.createElement(Wp, {
					location: s.location,
					revalidation: s.revalidation,
					component: E,
					error: g,
					children: p(),
					routeContext: { outlet: null, matches: d, isDataRoute: !0 },
					onError: u,
				})
			: p();
	}, null);
}
function Cu(e) {
	return `${e} must be used within a data router.  See https://reactrouter.com/en/main/routers/picking-a-router.`;
}
function sv(e) {
	const t = f.useContext(tl);
	return ye(t, Cu(e)), t;
}
function lv(e) {
	const t = f.useContext(tc);
	return ye(t, Cu(e)), t;
}
function nv(e) {
	const t = f.useContext(Gt);
	return ye(t, Cu(e)), t;
}
function Tu(e) {
	const t = nv(e),
		a = t.matches[t.matches.length - 1];
	return (
		ye(
			a.route.id,
			`${e} can only be used on routes that contain a unique "id"`,
		),
		a.route.id
	);
}
function iv() {
	return Tu("useRouteId");
}
function cv() {
	var s;
	const e = f.useContext(Eu),
		t = lv("useRouteError"),
		a = Tu("useRouteError");
	return e !== void 0 ? e : (s = t.errors) == null ? void 0 : s[a];
}
function rv() {
	const { router: e } = sv("useNavigate"),
		t = Tu("useNavigate"),
		a = f.useRef(!1);
	return (
		Jp(() => {
			a.current = !0;
		}),
		f.useCallback(
			async (n, i = {}) => {
				Et(a.current, Kp),
					a.current &&
						(typeof n == "number"
							? await e.navigate(n)
							: await e.navigate(n, { fromRouteId: t, ...i }));
			},
			[e, t],
		)
	);
}
var xf = {};
function Pp(e, t, a) {
	!t && !xf[e] && ((xf[e] = !0), Et(!1, a));
}
f.memo(ov);
function ov({
	routes: e,
	manifest: t,
	future: a,
	state: s,
	isStatic: n,
	onError: i,
}) {
	return Fp(e, void 0, { manifest: t, state: s, isStatic: n, onError: i });
}
function uv({ to: e, replace: t, state: a, relative: s }) {
	ye(
		al(),
		"<Navigate> may be used only in the context of a <Router> component.",
	);
	const { static: n } = f.useContext(ut);
	Et(
		!n,
		"<Navigate> must not be used on the initial render in a <StaticRouter>. This is a no-op, but you should modify your code so the <Navigate> is only ever rendered in response to some user interaction or state change.",
	);
	const { matches: i } = f.useContext(Gt),
		{ pathname: c } = dt(),
		r = ac(),
		o = ec(e, wu(i), c, s === "path"),
		u = JSON.stringify(o);
	return (
		f.useEffect(() => {
			r(JSON.parse(u), { replace: t, state: a, relative: s });
		}, [r, u, s, t, a]),
		null
	);
}
function Ue(e) {
	ye(
		!1,
		"A <Route> is only ever to be used as the child of <Routes> element, never rendered directly. Please wrap your <Route> in a <Routes>.",
	);
}
function dv({
	basename: e = "/",
	children: t = null,
	location: a,
	navigationType: s = "POP",
	navigator: n,
	static: i = !1,
	useTransitions: c,
}) {
	ye(
		!al(),
		"You cannot render a <Router> inside another <Router>. You should never have more than one in your app.",
	);
	const r = e.replace(/^\/*/, "/"),
		o = f.useMemo(
			() => ({
				basename: r,
				navigator: n,
				static: i,
				useTransitions: c,
				future: {},
			}),
			[r, n, i, c],
		);
	typeof a == "string" && (a = el(a));
	const {
			pathname: u = "/",
			search: h = "",
			hash: m = "",
			state: x = null,
			key: g = "default",
			mask: N,
		} = a,
		E = f.useMemo(() => {
			const j = ca(u, r);
			return j == null
				? null
				: {
						location: {
							pathname: j,
							search: h,
							hash: m,
							state: x,
							key: g,
							mask: N,
						},
						navigationType: s,
					};
		}, [r, u, h, m, x, g, s, N]);
	return (
		Et(
			E != null,
			`<Router basename="${r}"> is not able to match the URL "${u}${h}${m}" because it does not start with the basename, so the <Router> won't render anything.`,
		),
		E == null
			? null
			: f.createElement(
					ut.Provider,
					{ value: o },
					f.createElement(un.Provider, { children: t, value: E }),
				)
	);
}
function fv({ children: e, location: t }) {
	return Wy(ho(e), t);
}
function ho(e, t = []) {
	const a = [];
	return (
		f.Children.forEach(e, (s, n) => {
			if (!f.isValidElement(s)) return;
			const i = [...t, n];
			if (s.type === f.Fragment) {
				a.push.apply(a, ho(s.props.children, i));
				return;
			}
			ye(
				s.type === Ue,
				`[${typeof s.type == "string" ? s.type : s.type.name}] is not a <Route> component. All component children of <Routes> must be a <Route> or <React.Fragment>`,
			),
				ye(
					!s.props.index || !s.props.children,
					"An index route cannot have child routes.",
				);
			const c = {
				id: s.props.id || i.join("-"),
				caseSensitive: s.props.caseSensitive,
				element: s.props.element,
				Component: s.props.Component,
				index: s.props.index,
				path: s.props.path,
				middleware: s.props.middleware,
				loader: s.props.loader,
				action: s.props.action,
				hydrateFallbackElement: s.props.hydrateFallbackElement,
				HydrateFallback: s.props.HydrateFallback,
				errorElement: s.props.errorElement,
				ErrorBoundary: s.props.ErrorBoundary,
				hasErrorBoundary:
					s.props.hasErrorBoundary === !0 ||
					s.props.ErrorBoundary != null ||
					s.props.errorElement != null,
				shouldRevalidate: s.props.shouldRevalidate,
				handle: s.props.handle,
				lazy: s.props.lazy,
			};
			s.props.children && (c.children = ho(s.props.children, i)), a.push(c);
		}),
		a
	);
}
var Pn = "get",
	In = "application/x-www-form-urlencoded";
function sc(e) {
	return typeof HTMLElement < "u" && e instanceof HTMLElement;
}
function mv(e) {
	return sc(e) && e.tagName.toLowerCase() === "button";
}
function hv(e) {
	return sc(e) && e.tagName.toLowerCase() === "form";
}
function pv(e) {
	return sc(e) && e.tagName.toLowerCase() === "input";
}
function xv(e) {
	return !!(e.metaKey || e.altKey || e.ctrlKey || e.shiftKey);
}
function gv(e, t) {
	return e.button === 0 && (!t || t === "_self") && !xv(e);
}
function po(e = "") {
	return new URLSearchParams(
		typeof e == "string" || Array.isArray(e) || e instanceof URLSearchParams
			? e
			: Object.keys(e).reduce((t, a) => {
					const s = e[a];
					return t.concat(Array.isArray(s) ? s.map((n) => [a, n]) : [[a, s]]);
				}, []),
	);
}
function bv(e, t) {
	const a = po(e);
	return (
		t &&
			t.forEach((s, n) => {
				a.has(n) ||
					t.getAll(n).forEach((i) => {
						a.append(n, i);
					});
			}),
		a
	);
}
var Dn = null;
function yv() {
	if (Dn === null)
		try {
			new FormData(document.createElement("form"), 0), (Dn = !1);
		} catch {
			Dn = !0;
		}
	return Dn;
}
var vv = new Set([
	"application/x-www-form-urlencoded",
	"multipart/form-data",
	"text/plain",
]);
function rr(e) {
	return e != null && !vv.has(e)
		? (Et(
				!1,
				`"${e}" is not a valid \`encType\` for \`<Form>\`/\`<fetcher.Form>\` and will default to "${In}"`,
			),
			null)
		: e;
}
function jv(e, t) {
	let a, s, n, i, c;
	if (hv(e)) {
		const r = e.getAttribute("action");
		(s = r ? ca(r, t) : null),
			(a = e.getAttribute("method") || Pn),
			(n = rr(e.getAttribute("enctype")) || In),
			(i = new FormData(e));
	} else if (mv(e) || (pv(e) && (e.type === "submit" || e.type === "image"))) {
		const r = e.form;
		if (r == null)
			throw new Error(
				'Cannot submit a <button> or <input type="submit"> without a <form>',
			);
		const o = e.getAttribute("formaction") || r.getAttribute("action");
		if (
			((s = o ? ca(o, t) : null),
			(a = e.getAttribute("formmethod") || r.getAttribute("method") || Pn),
			(n =
				rr(e.getAttribute("formenctype")) ||
				rr(r.getAttribute("enctype")) ||
				In),
			(i = new FormData(r, e)),
			!yv())
		) {
			const { name: u, type: h, value: m } = e;
			if (h === "image") {
				const x = u ? `${u}.` : "";
				i.append(`${x}x`, "0"), i.append(`${x}y`, "0");
			} else u && i.append(u, m);
		}
	} else {
		if (sc(e))
			throw new Error(
				'Cannot submit element that is not <form>, <button>, or <input type="submit|image">',
			);
		(a = Pn), (s = null), (n = In), (c = e);
	}
	return (
		i && n === "text/plain" && ((c = i), (i = void 0)),
		{ action: s, method: a.toLowerCase(), encType: n, formData: i, body: c }
	);
}
Object.getOwnPropertyNames(Object.prototype).sort().join("\0");
function _u(e, t) {
	if (e === !1 || e === null || typeof e > "u") throw new Error(t);
}
function Ip(e, t, a, s) {
	const n =
		typeof e == "string"
			? new URL(
					e,
					typeof window > "u"
						? "server://singlefetch/"
						: window.location.origin,
				)
			: e;
	return (
		a
			? n.pathname.endsWith("/")
				? (n.pathname = `${n.pathname}_.${s}`)
				: (n.pathname = `${n.pathname}.${s}`)
			: n.pathname === "/"
				? (n.pathname = `_root.${s}`)
				: t && ca(n.pathname, t) === "/"
					? (n.pathname = `${zi(t)}/_root.${s}`)
					: (n.pathname = `${zi(n.pathname)}.${s}`),
		n
	);
}
async function Nv(e, t) {
	if (e.id in t) return t[e.id];
	try {
		const a = await import(e.module);
		return (t[e.id] = a), a;
	} catch (a) {
		return (
			console.error(
				`Error loading route module \`${e.module}\`, reloading page...`,
			),
			console.error(a),
			window.__reactRouterContext && window.__reactRouterContext.isSpaMode,
			window.location.reload(),
			new Promise(() => {})
		);
	}
}
function Sv(e) {
	return e == null
		? !1
		: e.href == null
			? e.rel === "preload" &&
				typeof e.imageSrcSet == "string" &&
				typeof e.imageSizes == "string"
			: typeof e.rel == "string" && typeof e.href == "string";
}
async function wv(e, t, a) {
	const s = await Promise.all(
		e.map(async (n) => {
			const i = t.routes[n.route.id];
			if (i) {
				const c = await Nv(i, a);
				return c.links ? c.links() : [];
			}
			return [];
		}),
	);
	return _v(
		s
			.flat(1)
			.filter(Sv)
			.filter((n) => n.rel === "stylesheet" || n.rel === "preload")
			.map((n) =>
				n.rel === "stylesheet"
					? { ...n, rel: "prefetch", as: "style" }
					: { ...n, rel: "prefetch" },
			),
	);
}
function gf(e, t, a, s, n, i) {
	const c = (o, u) => (a[u] ? o.route.id !== a[u].route.id : !0),
		r = (o, u) => {
			var h;
			return (
				a[u].pathname !== o.pathname ||
				(((h = a[u].route.path) == null ? void 0 : h.endsWith("*")) &&
					a[u].params["*"] !== o.params["*"])
			);
		};
	return i === "assets"
		? t.filter((o, u) => c(o, u) || r(o, u))
		: i === "data"
			? t.filter((o, u) => {
					var m;
					const h = s.routes[o.route.id];
					if (!h || !h.hasLoader) return !1;
					if (c(o, u) || r(o, u)) return !0;
					if (o.route.shouldRevalidate) {
						const x = o.route.shouldRevalidate({
							currentUrl: new URL(
								n.pathname + n.search + n.hash,
								window.origin,
							),
							currentParams: ((m = a[0]) == null ? void 0 : m.params) || {},
							nextUrl: new URL(e, window.origin),
							nextParams: o.params,
							defaultShouldRevalidate: !0,
						});
						if (typeof x == "boolean") return x;
					}
					return !0;
				})
			: [];
}
function Ev(e, t, { includeHydrateFallback: a } = {}) {
	return Cv(
		e.flatMap((s) => {
			const n = t.routes[s.route.id];
			if (!n) return [];
			let i = [n.module];
			return (
				n.clientActionModule && (i = i.concat(n.clientActionModule)),
				n.clientLoaderModule && (i = i.concat(n.clientLoaderModule)),
				a && n.hydrateFallbackModule && (i = i.concat(n.hydrateFallbackModule)),
				n.imports && (i = i.concat(n.imports)),
				i
			);
		}),
	);
}
function Cv(e) {
	return [...new Set(e)];
}
function Tv(e) {
	const t = {},
		a = Object.keys(e).sort();
	for (const s of a) t[s] = e[s];
	return t;
}
function _v(e, t) {
	const a = new Set();
	return (
		new Set(t),
		e.reduce((s, n) => {
			const i = JSON.stringify(Tv(n));
			return a.has(i) || (a.add(i), s.push({ key: i, link: n })), s;
		}, [])
	);
}
function Au() {
	const e = f.useContext(tl);
	return (
		_u(
			e,
			"You must render this element inside a <DataRouterContext.Provider> element",
		),
		e
	);
}
function Av() {
	const e = f.useContext(tc);
	return (
		_u(
			e,
			"You must render this element inside a <DataRouterStateContext.Provider> element",
		),
		e
	);
}
var Ru = f.createContext(void 0);
Ru.displayName = "FrameworkContext";
function lc() {
	const e = f.useContext(Ru);
	return (
		_u(e, "You must render this element inside a <HydratedRouter> element"), e
	);
}
function Rv(e, t) {
	const a = f.useContext(Ru),
		[s, n] = f.useState(!1),
		[i, c] = f.useState(!1),
		{
			onFocus: r,
			onBlur: o,
			onMouseEnter: u,
			onMouseLeave: h,
			onTouchStart: m,
		} = t,
		x = f.useRef(null);
	f.useEffect(() => {
		if ((e === "render" && c(!0), e === "viewport")) {
			const E = (d) => {
					d.forEach((p) => {
						c(p.isIntersecting);
					});
				},
				j = new IntersectionObserver(E, { threshold: 0.5 });
			return (
				x.current && j.observe(x.current),
				() => {
					j.disconnect();
				}
			);
		}
	}, [e]),
		f.useEffect(() => {
			if (s) {
				const E = setTimeout(() => {
					c(!0);
				}, 100);
				return () => {
					clearTimeout(E);
				};
			}
		}, [s]);
	const g = () => {
			n(!0);
		},
		N = () => {
			n(!1), c(!1);
		};
	return a
		? e !== "intent"
			? [i, x, {}]
			: [
					i,
					x,
					{
						onFocus: hl(r, g),
						onBlur: hl(o, N),
						onMouseEnter: hl(u, g),
						onMouseLeave: hl(h, N),
						onTouchStart: hl(m, g),
					},
				]
		: [!1, x, {}];
}
function hl(e, t) {
	return (a) => {
		e && e(a), a.defaultPrevented || t(a);
	};
}
function Ov({ page: e, ...t }) {
	const a = Gy(),
		{ nonce: s } = lc(),
		{ router: n } = Au(),
		i = f.useMemo(() => Lp(n.routes, e, n.basename), [n.routes, e, n.basename]);
	return i
		? (t.nonce == null && s && (t = { ...t, nonce: s }),
			a
				? f.createElement(Mv, { page: e, matches: i, ...t })
				: f.createElement(zv, { page: e, matches: i, ...t }))
		: null;
}
function Dv(e) {
	const { manifest: t, routeModules: a } = lc(),
		[s, n] = f.useState([]);
	return (
		f.useEffect(() => {
			let i = !1;
			return (
				wv(e, t, a).then((c) => {
					i || n(c);
				}),
				() => {
					i = !0;
				}
			);
		}, [e, t, a]),
		s
	);
}
function Mv({ page: e, matches: t, ...a }) {
	const s = dt(),
		{ future: n } = lc(),
		{ basename: i } = Au(),
		c = f.useMemo(() => {
			if (e === s.pathname + s.search + s.hash) return [];
			let r = Ip(e, i, n.v8_trailingSlashAwareDataRequests, "rsc"),
				o = !1,
				u = [];
			for (const h of t)
				typeof h.route.shouldRevalidate == "function"
					? (o = !0)
					: u.push(h.route.id);
			return (
				o && u.length > 0 && r.searchParams.set("_routes", u.join(",")),
				[r.pathname + r.search]
			);
		}, [i, n.v8_trailingSlashAwareDataRequests, e, s, t]);
	return f.createElement(
		f.Fragment,
		null,
		c.map((r) =>
			f.createElement("link", {
				key: r,
				rel: "prefetch",
				as: "fetch",
				href: r,
				...a,
			}),
		),
	);
}
function zv({ page: e, matches: t, ...a }) {
	const s = dt(),
		{ future: n, manifest: i, routeModules: c } = lc(),
		{ basename: r } = Au(),
		{ loaderData: o, matches: u } = Av(),
		h = f.useMemo(() => gf(e, t, u, i, s, "data"), [e, t, u, i, s]),
		m = f.useMemo(() => gf(e, t, u, i, s, "assets"), [e, t, u, i, s]),
		x = f.useMemo(() => {
			if (e === s.pathname + s.search + s.hash) return [];
			let E = new Set(),
				j = !1;
			if (
				(t.forEach((p) => {
					var v;
					const b = i.routes[p.route.id];
					!b ||
						!b.hasLoader ||
						((!h.some((R) => R.route.id === p.route.id) &&
							p.route.id in o &&
							(v = c[p.route.id]) != null &&
							v.shouldRevalidate) ||
						b.hasClientLoader
							? (j = !0)
							: E.add(p.route.id));
				}),
				E.size === 0)
			)
				return [];
			const d = Ip(e, r, n.v8_trailingSlashAwareDataRequests, "data");
			return (
				j &&
					E.size > 0 &&
					d.searchParams.set(
						"_routes",
						t
							.filter((p) => E.has(p.route.id))
							.map((p) => p.route.id)
							.join(","),
					),
				[d.pathname + d.search]
			);
		}, [r, n.v8_trailingSlashAwareDataRequests, o, s, i, h, t, e, c]),
		g = f.useMemo(() => Ev(m, i), [m, i]),
		N = Dv(m);
	return f.createElement(
		f.Fragment,
		null,
		x.map((E) =>
			f.createElement("link", {
				key: E,
				rel: "prefetch",
				as: "fetch",
				href: E,
				...a,
			}),
		),
		g.map((E) =>
			f.createElement("link", { key: E, rel: "modulepreload", href: E, ...a }),
		),
		N.map(({ key: E, link: j }) =>
			f.createElement("link", {
				key: E,
				nonce: a.nonce,
				...j,
				crossOrigin: j.crossOrigin ?? a.crossOrigin,
			}),
		),
	);
}
function Uv(...e) {
	return (t) => {
		e.forEach((a) => {
			typeof a == "function" ? a(t) : a != null && (a.current = t);
		});
	};
}
var Lv =
	typeof window < "u" &&
	typeof window.document < "u" &&
	typeof window.document.createElement < "u";
try {
	Lv && (window.__reactRouterVersion = "7.18.2");
} catch {}
function kv({ basename: e, children: t, useTransitions: a, window: s }) {
	const n = f.useRef();
	n.current == null && (n.current = hy({ window: s, v5Compat: !0 }));
	const i = n.current,
		[c, r] = f.useState({ action: i.action, location: i.location }),
		o = f.useCallback(
			(u) => {
				a === !1 ? r(u) : f.startTransition(() => r(u));
			},
			[a],
		);
	return (
		f.useLayoutEffect(() => i.listen(o), [i, o]),
		f.createElement(dv, {
			basename: e,
			children: t,
			location: c.location,
			navigationType: c.action,
			navigator: i,
			useTransitions: a,
		})
	);
}
var ue = f.forwardRef(
	(
		{
			onClick: t,
			discover: a = "render",
			prefetch: s = "none",
			relative: n,
			reloadDocument: i,
			replace: c,
			mask: r,
			state: o,
			target: u,
			to: h,
			preventScrollReset: m,
			viewTransition: x,
			defaultShouldRevalidate: g,
			...N
		},
		E,
	) => {
		const { basename: j, navigator: d, useTransitions: p } = f.useContext(ut),
			b = typeof h == "string" && Su.test(h),
			v = Vp(h, j);
		h = v.to;
		let R = Jy(h, { relative: n }),
			T = dt(),
			D = null;
		if (r) {
			const Q = ec(r, [], T.mask ? T.mask.pathname : "/", !0);
			j !== "/" && (Q.pathname = Q.pathname === "/" ? j : At([j, Q.pathname])),
				(D = d.createHref(Q));
		}
		const [L, S, z] = Rv(s, N),
			H = Yv(h, {
				replace: c,
				mask: r,
				state: o,
				target: u,
				preventScrollReset: m,
				relative: n,
				viewTransition: x,
				defaultShouldRevalidate: g,
				useTransitions: p,
			});
		function w(Q) {
			t && t(Q), Q.defaultPrevented || H(Q);
		}
		const Y = !(v.isExternal || i),
			q = f.createElement("a", {
				...N,
				...z,
				href: (Y ? D : void 0) || v.absoluteURL || R,
				onClick: Y ? w : t,
				ref: Uv(E, S),
				target: u,
				"data-discover": !b && a === "render" ? "true" : void 0,
			});
		return L && !b
			? f.createElement(f.Fragment, null, q, f.createElement(Ov, { page: R }))
			: q;
	},
);
ue.displayName = "Link";
var Bv = f.forwardRef(
	(
		{
			"aria-current": t = "page",
			caseSensitive: a = !1,
			className: s = "",
			end: n = !1,
			style: i,
			to: c,
			viewTransition: r,
			children: o,
			...u
		},
		h,
	) => {
		let m = dn(c, { relative: u.relative }),
			x = dt(),
			g = f.useContext(tc),
			{ navigator: N, basename: E } = f.useContext(ut),
			j = g != null && Zv(m) && r === !0,
			d = N.encodeLocation ? N.encodeLocation(m).pathname : m.pathname,
			p = x.pathname,
			b =
				g && g.navigation && g.navigation.location
					? g.navigation.location.pathname
					: null;
		a ||
			((p = p.toLowerCase()),
			(b = b ? b.toLowerCase() : null),
			(d = d.toLowerCase())),
			b && E && (b = ca(b, E) || b);
		const v = d !== "/" && d.endsWith("/") ? d.length - 1 : d.length;
		let R = p === d || (!n && p.startsWith(d) && p.charAt(v) === "/"),
			T =
				b != null &&
				(b === d || (!n && b.startsWith(d) && b.charAt(d.length) === "/")),
			D = { isActive: R, isPending: T, isTransitioning: j },
			L = R ? t : void 0,
			S;
		typeof s == "function"
			? (S = s(D))
			: (S = [
					s,
					R ? "active" : null,
					T ? "pending" : null,
					j ? "transitioning" : null,
				]
					.filter(Boolean)
					.join(" "));
		const z = typeof i == "function" ? i(D) : i;
		return f.createElement(
			ue,
			{
				...u,
				"aria-current": L,
				className: S,
				ref: h,
				style: z,
				to: c,
				viewTransition: r,
			},
			typeof o == "function" ? o(D) : o,
		);
	},
);
Bv.displayName = "NavLink";
var qv = f.forwardRef(
	(
		{
			discover: e = "render",
			fetcherKey: t,
			navigate: a,
			reloadDocument: s,
			replace: n,
			state: i,
			method: c = Pn,
			action: r,
			onSubmit: o,
			relative: u,
			preventScrollReset: h,
			viewTransition: m,
			defaultShouldRevalidate: x,
			...g
		},
		N,
	) => {
		const { useTransitions: E } = f.useContext(ut),
			j = Qv(),
			d = Xv(r, { relative: u }),
			p = c.toLowerCase() === "get" ? "get" : "post",
			b = typeof r == "string" && Su.test(r),
			v = (R) => {
				if ((o && o(R), R.defaultPrevented)) return;
				R.preventDefault();
				const T = R.nativeEvent.submitter,
					D = (T == null ? void 0 : T.getAttribute("formmethod")) || c,
					L = () =>
						j(T || R.currentTarget, {
							fetcherKey: t,
							method: D,
							navigate: a,
							replace: n,
							state: i,
							relative: u,
							preventScrollReset: h,
							viewTransition: m,
							defaultShouldRevalidate: x,
						});
				E && a !== !1 ? f.startTransition(() => L()) : L();
			};
		return f.createElement("form", {
			ref: N,
			method: p,
			action: d,
			onSubmit: s ? o : v,
			...g,
			"data-discover": !b && e === "render" ? "true" : void 0,
		});
	},
);
qv.displayName = "Form";
function Hv(e) {
	return `${e} must be used within a data router.  See https://reactrouter.com/en/main/routers/picking-a-router.`;
}
function ex(e) {
	const t = f.useContext(tl);
	return ye(t, Hv(e)), t;
}
function Yv(
	e,
	{
		target: t,
		replace: a,
		mask: s,
		state: n,
		preventScrollReset: i,
		relative: c,
		viewTransition: r,
		defaultShouldRevalidate: o,
		useTransitions: u,
	} = {},
) {
	const h = ac(),
		m = dt(),
		x = dn(e, { relative: c });
	return f.useCallback(
		(g) => {
			if (gv(g, t)) {
				g.preventDefault();
				const N = a !== void 0 ? a : Fl(m) === Fl(x),
					E = () =>
						h(e, {
							replace: N,
							mask: s,
							state: n,
							preventScrollReset: i,
							relative: c,
							viewTransition: r,
							defaultShouldRevalidate: o,
						});
				u ? f.startTransition(() => E()) : E();
			}
		},
		[m, h, x, a, s, n, t, e, i, c, r, o, u],
	);
}
function tx(e) {
	Et(
		typeof URLSearchParams < "u",
		"You cannot use the `useSearchParams` hook in a browser that does not support the URLSearchParams API. If you need to support Internet Explorer 11, we recommend you load a polyfill such as https://github.com/ungap/url-search-params.",
	);
	const t = f.useRef(po(e)),
		a = f.useRef(!1),
		s = dt(),
		n = f.useMemo(() => bv(s.search, a.current ? null : t.current), [s.search]),
		i = ac(),
		c = f.useCallback(
			(r, o) => {
				const u = po(typeof r == "function" ? r(new URLSearchParams(n)) : r);
				(a.current = !0), i("?" + u, o);
			},
			[i, n],
		);
	return [n, c];
}
var Gv = 0,
	Vv = () => `__${String(++Gv)}__`;
function Qv() {
	const { router: e } = ex("useSubmit"),
		{ basename: t } = f.useContext(ut),
		a = iv(),
		s = e.fetch,
		n = e.navigate;
	return f.useCallback(
		async (i, c = {}) => {
			const {
				action: r,
				method: o,
				encType: u,
				formData: h,
				body: m,
			} = jv(i, t);
			if (c.navigate === !1) {
				const x = c.fetcherKey || Vv();
				await s(x, a, c.action || r, {
					defaultShouldRevalidate: c.defaultShouldRevalidate,
					preventScrollReset: c.preventScrollReset,
					formData: h,
					body: m,
					formMethod: c.method || o,
					formEncType: c.encType || u,
					flushSync: c.flushSync,
				});
			} else
				await n(c.action || r, {
					defaultShouldRevalidate: c.defaultShouldRevalidate,
					preventScrollReset: c.preventScrollReset,
					formData: h,
					body: m,
					formMethod: c.method || o,
					formEncType: c.encType || u,
					replace: c.replace,
					state: c.state,
					fromRouteId: a,
					flushSync: c.flushSync,
					viewTransition: c.viewTransition,
				});
		},
		[s, n, t, a],
	);
}
function Xv(e, { relative: t } = {}) {
	const { basename: a } = f.useContext(ut),
		s = f.useContext(Gt);
	ye(s, "useFormAction must be used inside a RouteContext");
	const [n] = s.matches.slice(-1),
		i = { ...dn(e || ".", { relative: t }) },
		c = dt();
	if (e == null) {
		i.search = c.search;
		const r = new URLSearchParams(i.search),
			o = r.getAll("index");
		if (o.some((h) => h === "")) {
			r.delete("index"),
				o.filter((m) => m).forEach((m) => r.append("index", m));
			const h = r.toString();
			i.search = h ? `?${h}` : "";
		}
	}
	return (
		(!e || e === ".") &&
			n.route.index &&
			(i.search = i.search ? i.search.replace(/^\?/, "?index&") : "?index"),
		a !== "/" && (i.pathname = i.pathname === "/" ? a : At([a, i.pathname])),
		Fl(i)
	);
}
function Zv(e, { relative: t } = {}) {
	const a = f.useContext(Zp);
	ye(
		a != null,
		"`useViewTransitionState` must be used within `react-router-dom`'s `RouterProvider`.  Did you accidentally import `RouterProvider` from `react-router`?",
	);
	const { basename: s } = ex("useViewTransitionState"),
		n = dn(e, { relative: t });
	if (!a.isTransitioning) return !1;
	const i = ca(a.currentLocation.pathname, s) || a.currentLocation.pathname,
		c = ca(a.nextLocation.pathname, s) || a.nextLocation.pathname;
	return Mi(n.pathname, c) != null || Mi(n.pathname, i) != null;
}
function $v({ children: e }) {
	const [t, a] = f.useState(!0);
	return (
		f.useEffect(() => {
			const s = window.setTimeout(() => a(!1), 150);
			return () => window.clearTimeout(s);
		}, []),
		f.useEffect(() => {
			const s = [
				"min-h-screen",
				"bg-base-200",
				"flex",
				"items-center",
				"justify-center",
			];
			return (
				document.body.classList.add(...s),
				() => document.body.classList.remove(...s)
			);
		}, []),
		l.jsxs(l.Fragment, {
			children: [
				t &&
					l.jsx("div", {
						className:
							"fixed inset-0 z-50 flex items-center justify-center bg-base-200/95 backdrop-blur-sm",
						children: l.jsxs("div", {
							className: "flex flex-col items-center gap-4",
							children: [
								l.jsxs("div", {
									className: "relative",
									children: [
										l.jsx("div", {
											className:
												"w-16 h-16 rounded-full border-4 border-base-300",
										}),
										l.jsx("div", {
											className:
												"absolute top-0 left-0 w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin",
										}),
									],
								}),
								l.jsxs("div", {
									className: "flex items-center gap-2 text-base-content/70",
									children: [
										l.jsx("span", {
											className: "text-lg font-medium",
											children: "Loading",
										}),
										l.jsxs("span", {
											className: "flex gap-1",
											children: [
												l.jsx("span", {
													className:
														"w-1.5 h-1.5 rounded-full bg-primary animate-bounce",
												}),
												l.jsx("span", {
													className:
														"w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:150ms]",
												}),
												l.jsx("span", {
													className:
														"w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:300ms]",
												}),
											],
										}),
									],
								}),
							],
						}),
					}),
				!t &&
					l.jsx("main", {
						className: "w-full flex items-center justify-center",
						children: e,
					}),
			],
		})
	);
}
const ax = { "X-Requested-With": "wa-scheduler-spa" };
function bf(e) {
	var a;
	const t = `${e}=`;
	return (
		((a = document.cookie.split("; ").find((s) => s.startsWith(t))) == null
			? void 0
			: a.slice(t.length)) || ""
	);
}
async function Kv() {
	const e = bf("XSRF-TOKEN");
	return e
		? decodeURIComponent(e)
		: (await fetch("/api/auth/csrf", {
				credentials: "same-origin",
				headers: ax,
			}),
			decodeURIComponent(bf("XSRF-TOKEN")));
}
async function Z(e, t = {}) {
	var c;
	const a = ((c = t.method) == null ? void 0 : c.toUpperCase()) || "GET",
		s = new Headers(t.headers),
		n = e.startsWith("/api/") ? e : `/api${e}`,
		i = n.startsWith("/api/v1/");
	return (
		i || s.set("X-Requested-With", ax["X-Requested-With"]),
		a !== "GET" && a !== "HEAD" && !i && s.set("X-CSRF-Token", await Kv()),
		fetch(n, { ...t, credentials: "same-origin", headers: s })
	);
}
async function kt(e, t = {}) {
	const a = await Z(e, t);
	if (a.status === 401)
		throw (
			((window.location.href = "/auth/login"), new Error("Not authenticated"))
		);
	const s = await a.json();
	if (!s.success) throw new Error(s.error || "Request failed");
	return s.data;
}
function Jv() {
	const [e, t] = f.useState(""),
		[a, s] = f.useState(""),
		[n, i] = f.useState(!1),
		[c, r] = f.useState(null);
	async function o(u) {
		u.preventDefault(), i(!0), r(null);
		try {
			const m = await (
				await Z("/auth/login", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ username: e, password: a }),
				})
			).json();
			m.success
				? (window.location.href = "/")
				: r(m.error || "Invalid credentials");
		} catch {
			r("Something went wrong. Please try again.");
		} finally {
			i(!1);
		}
	}
	return l.jsx($v, {
		children: l.jsx("div", {
			className: "card w-full max-w-md bg-base-100 shadow-xl",
			children: l.jsxs("div", {
				className: "card-body",
				children: [
					l.jsxs("div", {
						className: "text-center mb-6",
						children: [
							l.jsx("h1", {
								className: "text-3xl font-bold",
								children: "WA Scheduler",
							}),
							l.jsx("p", {
								className: "text-base-content/60 mt-2",
								children: "Sign in to your account",
							}),
						],
					}),
					c &&
						l.jsxs("div", {
							className: "alert alert-error mb-4",
							children: [
								l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
								l.jsx("span", { children: c }),
							],
						}),
					l.jsxs("form", {
						onSubmit: o,
						className: "space-y-4",
						children: [
							l.jsxs("div", {
								className: "form-control",
								children: [
									l.jsx("label", {
										className: "label",
										htmlFor: "username",
										children: l.jsx("span", {
											className: "label-text",
											children: "Username",
										}),
									}),
									l.jsx("input", {
										id: "username",
										type: "text",
										value: e,
										onChange: (u) => t(u.target.value),
										className: "input input-bordered",
										placeholder: "Enter username",
										required: !0,
										autoFocus: !0,
									}),
								],
							}),
							l.jsxs("div", {
								className: "form-control",
								children: [
									l.jsx("label", {
										className: "label",
										htmlFor: "password",
										children: l.jsx("span", {
											className: "label-text",
											children: "Password",
										}),
									}),
									l.jsx("input", {
										id: "password",
										type: "password",
										value: a,
										onChange: (u) => s(u.target.value),
										className: "input input-bordered",
										placeholder: "Enter password",
										required: !0,
									}),
								],
							}),
							l.jsx("div", {
								className: "form-control mt-2",
								children: l.jsx("button", {
									type: "submit",
									className: "btn btn-primary w-full",
									disabled: n,
									children: n
										? l.jsx("span", {
												className: "loading loading-spinner loading-sm",
											})
										: "Sign In",
								}),
							}),
						],
					}),
				],
			}),
		}),
	});
}
function Fv() {
	return l.jsx("footer", {
		className:
			"footer footer-center p-4 bg-base-100 text-base-content border-t border-base-200 mt-auto",
		children: l.jsxs("aside", {
			className: "flex items-center gap-2",
			children: [
				l.jsx("i", { className: "fa-brands fa-whatsapp text-primary" }),
				l.jsxs("p", {
					className: "text-sm opacity-70",
					children: [
						"WA Scheduler © ",
						new Date().getFullYear(),
						" — Built with ",
						" ",
						l.jsx("i", { className: "fa-solid fa-heart text-error text-xs" }),
					],
				}),
			],
		}),
	});
}
function Wv() {
	const [e, t] = f.useState(!0);
	return (
		f.useEffect(() => {
			const a = window.setTimeout(() => t(!1), 150);
			return () => window.clearTimeout(a);
		}, []),
		e
			? l.jsx("div", {
					className:
						"fixed inset-0 z-[99999] flex items-center justify-center bg-base-200/95 backdrop-blur-sm",
					children: l.jsxs("div", {
						className: "flex flex-col items-center gap-4",
						children: [
							l.jsxs("div", {
								className: "relative",
								children: [
									l.jsx("div", {
										className:
											"w-16 h-16 rounded-full border-4 border-base-300",
									}),
									l.jsx("div", {
										className:
											"absolute inset-0 w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin",
									}),
								],
							}),
							l.jsxs("div", {
								className: "flex items-center gap-2 text-base-content/70",
								children: [
									l.jsx("span", {
										className: "text-lg font-medium",
										children: "Loading",
									}),
									l.jsxs("span", {
										className: "flex gap-1",
										children: [
											l.jsx("span", {
												className:
													"w-1.5 h-1.5 rounded-full bg-primary animate-bounce",
											}),
											l.jsx("span", {
												className:
													"w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:150ms]",
											}),
											l.jsx("span", {
												className:
													"w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:300ms]",
											}),
										],
									}),
								],
							}),
						],
					}),
				})
			: null
	);
}
async function Pv(e) {
	e.preventDefault(),
		await Z("/auth/logout"),
		(window.location.href = "/auth/login");
}
const Iv = [
		{ label: "Dashboard", href: "/", icon: "fa-gauge-high" },
		{ label: "Session", href: "/session", icon: "fa-mobile-screen" },
		{ label: "Compose", href: "/compose", icon: "fa-pen-to-square" },
		{ label: "Queue", href: "/queue", icon: "fa-list-check" },
		{ label: "Scheduled", href: "/scheduled", icon: "fa-clock" },
	],
	ej = [
		{ label: "Contacts", href: "/contacts", icon: "fa-address-book" },
		{ label: "Templates", href: "/templates", icon: "fa-file-lines" },
		{ label: "Calendar", href: "/calendar", icon: "fa-calendar-days" },
		{ label: "Campaigns", href: "/campaign", icon: "fa-rocket" },
	],
	tj = [
		{ label: "API Access", href: "/api-access", icon: "fa-key" },
		{ label: "Logs", href: "/logs", icon: "fa-scroll" },
		{ label: "Settings", href: "/settings", icon: "fa-gear" },
	];
function or({ items: e, pathname: t }) {
	return e.map((a) =>
		l.jsx(
			"li",
			{
				children: l.jsxs(ue, {
					to: a.href,
					className: `gap-3${t === a.href ? " active" : ""}`,
					children: [
						l.jsx("i", { className: `fa-solid ${a.icon} icon-md` }),
						l.jsx("span", { children: a.label }),
					],
				}),
			},
			a.href,
		),
	);
}
function aj() {
	const { pathname: e } = dt();
	return l.jsxs("aside", {
		className: "menu bg-base-100 w-64 min-h-full border-r border-base-200",
		children: [
			l.jsx("div", {
				className: "p-4 border-b border-base-200",
				children: l.jsxs(ue, {
					to: "/",
					className:
						"flex items-center gap-3 text-xl font-bold text-primary hover:opacity-80 transition-opacity",
					children: [
						l.jsx("i", { className: "fa-brands fa-whatsapp text-2xl" }),
						l.jsx("span", { children: "WA Scheduler" }),
					],
				}),
			}),
			l.jsxs("ul", {
				className: "menu p-4 gap-1 w-full",
				children: [
					l.jsx("li", {
						className: "menu-title",
						children: l.jsx("span", {
							className: "text-xs uppercase tracking-wider opacity-60",
							children: "Navigation",
						}),
					}),
					l.jsx(or, { items: Iv, pathname: e }),
					l.jsx("div", { className: "divider my-2" }),
					l.jsx("li", {
						className: "menu-title",
						children: l.jsx("span", {
							className: "text-xs uppercase tracking-wider opacity-60",
							children: "Data",
						}),
					}),
					l.jsx(or, { items: ej, pathname: e }),
					l.jsx("div", { className: "divider my-2" }),
					l.jsx("li", {
						className: "menu-title",
						children: l.jsx("span", {
							className: "text-xs uppercase tracking-wider opacity-60",
							children: "System",
						}),
					}),
					l.jsx(or, { items: tj, pathname: e }),
				],
			}),
			l.jsx("div", {
				className:
					"absolute bottom-0 left-0 right-0 p-4 border-t border-base-200 bg-base-100",
				children: l.jsxs("a", {
					href: "/auth/logout",
					onClick: Pv,
					className: "btn btn-outline btn-error btn-sm w-full gap-2",
					children: [
						l.jsx("i", { className: "fa-solid fa-right-from-bracket" }),
						l.jsx("span", { children: "Logout" }),
					],
				}),
			}),
		],
	});
}
async function sj(e) {
	e.preventDefault(),
		await Z("/auth/logout"),
		(window.location.href = "/auth/login");
}
function Pe({ children: e }) {
	const [t, a] = f.useState(!1),
		[s, n] = f.useState(!1),
		[i, c] = f.useState(null),
		{ pathname: r } = dt();
	return (
		f.useEffect(() => {
			const o = [
				"min-h-screen",
				"flex",
				"flex-col",
				"bg-base-200",
				"text-base-content",
				"font-sans",
				"antialiased",
			];
			return (
				(document.documentElement.dataset.theme = "emerald"),
				document.body.classList.add(...o),
				() => {
					document.body.classList.remove(...o),
						(document.documentElement.dataset.theme = "light");
				}
			);
		}, []),
		f.useEffect(() => {
			Z("/auth/me")
				.then((o) => o.json())
				.then((o) => {
					o.success && c(o.data.user.username);
				})
				.catch(() => {});
		}, []),
		f.useEffect(() => {
			a(!1);
		}, [r]),
		l.jsxs(l.Fragment, {
			children: [
				l.jsx(Wv, {}),
				l.jsxs("div", {
					className: "drawer lg:drawer-open",
					children: [
						l.jsx("input", {
							id: "drawer",
							type: "checkbox",
							className: "drawer-toggle",
							checked: t,
							onChange: (o) => a(o.target.checked),
						}),
						l.jsxs("div", {
							className: "drawer-content flex flex-col min-h-screen",
							children: [
								l.jsx("header", {
									className:
										"sticky top-0 z-40 lg:hidden bg-base-100 border-b border-base-200 shadow-sm",
									children: l.jsxs("div", {
										className: "flex items-center justify-between px-4 h-14",
										children: [
											l.jsx("label", {
												htmlFor: "drawer",
												className: "btn btn-ghost btn-square",
												"aria-label": "Open menu",
												children: l.jsx("i", {
													className: "fa-solid fa-bars text-xl",
												}),
											}),
											l.jsxs(ue, {
												to: "/",
												className:
													"flex items-center gap-2 text-primary font-bold",
												children: [
													l.jsx("i", {
														className: "fa-brands fa-whatsapp text-xl",
													}),
													l.jsx("span", {
														className: "text-sm",
														children: "WA Scheduler",
													}),
												],
											}),
											l.jsxs("div", {
												className: `dropdown dropdown-end${s ? " dropdown-open" : ""}`,
												children: [
													l.jsx("button", {
														type: "button",
														className: "btn btn-ghost btn-circle avatar",
														onClick: () => n((o) => !o),
														children: l.jsx("div", {
															className:
																"w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center",
															children: l.jsx("i", {
																className: "fa-solid fa-user text-primary",
															}),
														}),
													}),
													l.jsxs("ul", {
														className:
															"dropdown-content z-10 menu p-2 shadow-lg bg-base-100 rounded-box w-52 border border-base-200",
														children: [
															l.jsx("li", {
																className: "menu-title",
																children: l.jsx("span", {
																	className: "text-xs opacity-60",
																	children: "Signed in as",
																}),
															}),
															l.jsx("li", {
																children: l.jsxs("span", {
																	className: "font-medium text-sm",
																	children: [
																		l.jsx("i", {
																			className:
																				"fa-solid fa-user-circle text-primary",
																		}),
																		" ",
																		i || "...",
																	],
																}),
															}),
															l.jsx("div", { className: "divider my-1" }),
															l.jsx("li", {
																children: l.jsxs(ue, {
																	to: "/settings",
																	className: "gap-2",
																	onClick: () => n(!1),
																	children: [
																		l.jsx("i", {
																			className: "fa-solid fa-gear",
																		}),
																		"Settings",
																	],
																}),
															}),
															l.jsx("li", {
																children: l.jsxs("a", {
																	href: "/auth/logout",
																	onClick: sj,
																	className: "gap-2 text-error",
																	children: [
																		l.jsx("i", {
																			className:
																				"fa-solid fa-right-from-bracket",
																		}),
																		"Logout",
																	],
																}),
															}),
														],
													}),
												],
											}),
										],
									}),
								}),
								l.jsx("main", {
									className:
										"flex-1 min-h-full mx-auto w-full max-w-7xl px-3 sm:px-4 md:px-6 lg:px-8 py-4 fade-in",
									children: e,
								}),
								l.jsx(Fv, {}),
							],
						}),
						l.jsxs("div", {
							className: "drawer-side z-50",
							children: [
								l.jsx("label", {
									htmlFor: "drawer",
									"aria-label": "close sidebar",
									className: "drawer-overlay",
								}),
								l.jsx(aj, {}),
							],
						}),
					],
				}),
			],
		})
	);
}
const lj = {
	text: "fa-message",
	image: "fa-image",
	video: "fa-video",
	audio: "fa-music",
};
function nj(e) {
	return e === "connected"
		? "alert-success"
		: e === "connecting" || e === "qr"
			? "alert-warning"
			: "alert-error";
}
function ij(e) {
	return e === "connected"
		? "fa-circle-check"
		: e === "connecting" || e === "qr"
			? "fa-spinner fa-spin"
			: "fa-circle-xmark";
}
function cj(e) {
	return e === "connected"
		? "Connected"
		: e === "connecting"
			? "Connecting..."
			: e === "qr"
				? "Waiting for QR scan"
				: "Disconnected";
}
function rj() {
	const [e, t] = f.useState({ status: "disconnected" }),
		[a, s] = f.useState({ pending: 0, scheduled: 0, completed: 0, failed: 0 }),
		[n, i] = f.useState([]),
		[c, r] = f.useState(null);
	return (
		f.useEffect(() => {
			async function o() {
				try {
					const u = await kt("/");
					t(u.connectionState || { status: "disconnected" }),
						s(u.stats || {}),
						i(u.upcoming || []);
				} catch (u) {
					r(u.message || "Failed to load dashboard");
				}
			}
			o();
		}, []),
		l.jsx(Pe, {
			children: l.jsxs("div", {
				className: "container mx-auto px-4 py-8",
				children: [
					c &&
						l.jsxs("div", {
							className: "alert alert-error mb-6",
							children: [
								l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
								l.jsx("span", { children: c }),
							],
						}),
					l.jsxs("div", {
						className: `alert mb-6 animate-fade-in-up ${nj(e.status)}`,
						children: [
							l.jsx("i", { className: `fa-solid ${ij(e.status)} text-xl` }),
							l.jsxs("div", {
								children: [
									l.jsx("h3", {
										className: "font-bold",
										children: cj(e.status),
									}),
									l.jsx("div", {
										className: "text-xs",
										children: e.phoneNumber || e.name || "",
									}),
								],
							}),
							l.jsxs(ue, {
								to: "/session",
								className: "btn btn-sm gap-2",
								children: [
									l.jsx("i", { className: "fa-solid fa-mobile-screen" }),
									"Manage Session",
								],
							}),
						],
					}),
					l.jsxs("div", {
						className:
							"grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 md:gap-6 mb-8",
						children: [
							l.jsxs("div", {
								className:
									"stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up",
								style: { "--stat-index": 0 },
								children: [
									l.jsx("div", {
										className: "stat-figure text-primary",
										children: l.jsx("i", {
											className: "fa-solid fa-clock-rotate-left text-3xl",
										}),
									}),
									l.jsx("div", {
										className: "stat-title",
										children: "Pending",
									}),
									l.jsx("div", {
										className: "stat-value text-primary",
										children: a.pending || 0,
									}),
									l.jsx("div", {
										className: "stat-desc",
										children: "Messages in queue",
									}),
								],
							}),
							l.jsxs("div", {
								className:
									"stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up",
								style: { "--stat-index": 1 },
								children: [
									l.jsx("div", {
										className: "stat-figure text-warning",
										children: l.jsx("i", {
											className: "fa-solid fa-calendar-check text-3xl",
										}),
									}),
									l.jsx("div", {
										className: "stat-title",
										children: "Scheduled",
									}),
									l.jsx("div", {
										className: "stat-value text-warning",
										children: a.scheduled || 0,
									}),
									l.jsx("div", {
										className: "stat-desc",
										children: "Upcoming messages",
									}),
								],
							}),
							l.jsxs("div", {
								className:
									"stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up",
								style: { "--stat-index": 2 },
								children: [
									l.jsx("div", {
										className: "stat-figure text-success",
										children: l.jsx("i", {
											className: "fa-solid fa-circle-check text-3xl",
										}),
									}),
									l.jsx("div", {
										className: "stat-title",
										children: "Completed",
									}),
									l.jsx("div", {
										className: "stat-value text-success",
										children: a.completed || 0,
									}),
									l.jsx("div", {
										className: "stat-desc",
										children: "Messages sent",
									}),
								],
							}),
							l.jsxs("div", {
								className:
									"stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up",
								style: { "--stat-index": 3 },
								children: [
									l.jsx("div", {
										className: "stat-figure text-error",
										children: l.jsx("i", {
											className: "fa-solid fa-circle-xmark text-3xl",
										}),
									}),
									l.jsx("div", { className: "stat-title", children: "Failed" }),
									l.jsx("div", {
										className: "stat-value text-error",
										children: a.failed || 0,
									}),
									l.jsx("div", {
										className: "stat-desc",
										children: "Failed deliveries",
									}),
								],
							}),
						],
					}),
					l.jsxs("div", {
						className: "grid grid-cols-1 xl:grid-cols-2 gap-6",
						children: [
							l.jsx("div", {
								className:
									"card bg-base-100 shadow-xl card-hover animate-fade-in-up",
								children: l.jsxs("div", {
									className: "card-body",
									children: [
										l.jsxs("h2", {
											className: "card-title gap-2",
											children: [
												l.jsx("i", {
													className: "fa-solid fa-bolt text-warning",
												}),
												"Quick Actions",
											],
										}),
										l.jsxs("div", {
											className: "grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4",
											children: [
												l.jsxs(ue, {
													to: "/compose",
													className:
														"btn btn-primary btn-lg flex-col h-auto py-4 gap-2 hover-lift",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-pen-to-square text-2xl",
														}),
														l.jsx("span", { children: "Compose" }),
													],
												}),
												l.jsxs(ue, {
													to: "/queue",
													className:
														"btn btn-secondary btn-lg flex-col h-auto py-4 gap-2 hover-lift",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-list-check text-2xl",
														}),
														l.jsx("span", { children: "View Queue" }),
													],
												}),
												l.jsxs(ue, {
													to: "/session",
													className:
														"btn btn-accent btn-lg flex-col h-auto py-4 gap-2 hover-lift",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-mobile-screen text-2xl",
														}),
														l.jsx("span", { children: "Session" }),
													],
												}),
											],
										}),
										l.jsx("div", { className: "divider", children: "More" }),
										l.jsxs("div", {
											className: "flex flex-wrap gap-2",
											children: [
												l.jsxs(ue, {
													to: "/contacts",
													className: "btn btn-outline btn-sm gap-2",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-address-book",
														}),
														"Contacts",
													],
												}),
												l.jsxs(ue, {
													to: "/templates",
													className: "btn btn-outline btn-sm gap-2",
													children: [
														l.jsx("i", { className: "fa-solid fa-file-lines" }),
														"Templates",
													],
												}),
												l.jsxs(ue, {
													to: "/calendar",
													className: "btn btn-outline btn-sm gap-2",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-calendar-days",
														}),
														"Calendar",
													],
												}),
											],
										}),
									],
								}),
							}),
							l.jsx("div", {
								className:
									"card bg-base-100 shadow-xl card-hover animate-fade-in-up",
								children: l.jsxs("div", {
									className: "card-body",
									children: [
										l.jsxs("h2", {
											className: "card-title gap-2",
											children: [
												l.jsx("i", {
													className: "fa-solid fa-clock text-info",
												}),
												"Upcoming Scheduled Messages",
											],
										}),
										n.length > 0
											? l.jsxs(l.Fragment, {
													children: [
														l.jsx("div", {
															className: "overflow-x-auto",
															children: l.jsxs("table", {
																className: "table table-sm",
																children: [
																	l.jsx("thead", {
																		children: l.jsxs("tr", {
																			children: [
																				l.jsx("th", { children: "To" }),
																				l.jsx("th", { children: "Type" }),
																				l.jsx("th", { children: "Scheduled" }),
																			],
																		}),
																	}),
																	l.jsx("tbody", {
																		children: n.map((o) =>
																			l.jsxs(
																				"tr",
																				{
																					className: "hover",
																					children: [
																						l.jsx("td", {
																							className:
																								"max-w-[150px] truncate font-mono text-sm",
																							children: o.jid,
																						}),
																						l.jsx("td", {
																							children: l.jsxs("span", {
																								className:
																									"badge badge-sm badge-outline",
																								children: [
																									l.jsx("i", {
																										className: `fa-solid ${lj[o.type] || "fa-message"} mr-1`,
																									}),
																									o.type,
																								],
																							}),
																						}),
																						l.jsx("td", {
																							className: "text-sm",
																							children: new Date(
																								o.schedule_at,
																							).toLocaleString(),
																						}),
																					],
																				},
																				o._id || o.id,
																			),
																		),
																	}),
																],
															}),
														}),
														l.jsx("div", {
															className: "card-actions justify-end mt-4",
															children: l.jsxs(ue, {
																to: "/scheduled",
																className: "btn btn-ghost btn-sm gap-2",
																children: [
																	"View All",
																	l.jsx("i", {
																		className: "fa-solid fa-arrow-right",
																	}),
																],
															}),
														}),
													],
												})
											: l.jsxs("div", {
													className: "text-center py-8 text-base-content/60",
													children: [
														l.jsx("i", {
															className:
																"fa-solid fa-calendar-xmark text-4xl mb-4 opacity-30",
														}),
														l.jsx("p", { children: "No scheduled messages" }),
														l.jsxs(ue, {
															to: "/compose",
															className: "btn btn-primary btn-sm mt-4 gap-2",
															children: [
																l.jsx("i", { className: "fa-solid fa-plus" }),
																"Schedule a message",
															],
														}),
													],
												}),
									],
								}),
							}),
						],
					}),
				],
			}),
		})
	);
}
function oj() {
	return l.jsx("div", {
		className: "min-h-screen flex items-center justify-center bg-base-200 px-4",
		children: l.jsx("div", {
			className: "card w-full max-w-md bg-base-100 shadow-xl",
			children: l.jsxs("div", {
				className: "card-body items-center text-center",
				children: [
					l.jsx("i", {
						className: "fa-solid fa-compass text-6xl text-primary/40 mb-2",
					}),
					l.jsx("h1", { className: "text-3xl font-bold", children: "404" }),
					l.jsx("p", {
						className: "text-base-content/60",
						children: "Page not found.",
					}),
					l.jsxs(ue, {
						to: "/",
						className: "btn btn-primary mt-4 gap-2",
						children: [
							l.jsx("i", { className: "fa-solid fa-house" }),
							"Back to Dashboard",
						],
					}),
				],
			}),
		}),
	});
}
let Mn;
function uj() {
	return window.FullCalendar
		? Promise.resolve(window.FullCalendar)
		: Mn ||
				((Mn = new Promise((e, t) => {
					const a = document.createElement("script");
					(a.src =
						"https://cdn.jsdelivr.net/npm/fullcalendar@6.1.10/index.global.min.js"),
						(a.onload = () => e(window.FullCalendar)),
						(a.onerror = t),
						document.head.appendChild(a);
				})),
				Mn);
}
function dj(e) {
	return e
		? new Date(e).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
		: "";
}
function fj(e) {
	return e
		? new Date(e).toLocaleDateString([], {
				weekday: "long",
				year: "numeric",
				month: "long",
				day: "numeric",
			})
		: "";
}
function mj(e) {
	return {
		completed: "badge-success",
		failed: "badge-error",
		scheduled: "badge-warning",
		pending: "badge-info",
		cancelled: "badge-neutral",
	}[e];
}
function hj() {
	const e = f.useRef(null),
		t = f.useRef(null),
		a = f.useRef([]),
		[s, n] = f.useState(null),
		[i, c] = f.useState([]),
		[r, o] = f.useState(null);
	return (
		f.useEffect(() => {
			const u = document.createElement("link");
			(u.rel = "stylesheet"),
				(u.href = "/css/fullcalendar-theme.css"),
				document.head.appendChild(u);
			let h,
				m = !1;
			return (
				uj()
					.then((x) => {
						m ||
							((h = new x.Calendar(e.current, {
								initialView: "dayGridMonth",
								headerToolbar: {
									left: "prev,next today",
									center: "title",
									right: "dayGridMonth,timeGridWeek,timeGridDay",
								},
								buttonText: {
									today: "Today",
									month: "Month",
									week: "Week",
									day: "Day",
								},
								events(g, N, E) {
									Z("/calendar/events")
										.then((j) => j.json())
										.then((j) => {
											if (!j.success)
												throw new Error(j.error || "Failed to load events");
											const d = j.data || [];
											a.current = d;
											const p = {};
											d.forEach((b) => {
												const v = b.start.split("T")[0];
												p[v] || (p[v] = []), p[v].push(b);
											}),
												N(
													Object.entries(p).map(([b, v]) => ({
														id: `count-${b}`,
														title: `${v.length} scheduled`,
														start: b,
														allDay: !0,
														display: "block",
														backgroundColor:
															v.length > 3 ? "#f59e0b" : "#10b981",
														borderColor: v.length > 3 ? "#d97706" : "#059669",
														extendedProps: { count: v.length, events: v },
													})),
												);
										})
										.catch((j) => {
											o(j.message || "Failed to load calendar events"), E(j);
										});
								},
								themeSystem: "standard",
								height: "auto",
								aspectRatio: 1.5,
								eventClick(g) {
									var N;
									c(g.event.extendedProps.events || []),
										n(g.event.start),
										(N = t.current) == null || N.showModal();
								},
								dateClick(g) {
									var E;
									const N = a.current.filter(
										(j) => j.start && j.start.startsWith(g.dateStr),
									);
									N.length > 0 &&
										(c(N), n(g.date), (E = t.current) == null || E.showModal());
								},
							})),
							h.render());
					})
					.catch(() =>
						o(
							"Could not load the calendar library. Check your connection and reload.",
						),
					),
				() => {
					(m = !0), h == null || h.destroy(), u.remove();
				}
			);
		}, []),
		l.jsx(Pe, {
			children: l.jsxs("div", {
				children: [
					l.jsxs("div", {
						className:
							"flex flex-col sm:flex-row justify-between items-center gap-4 mb-6",
						children: [
							l.jsxs("div", {
								children: [
									l.jsxs("h1", {
										className: "text-3xl font-bold flex items-center gap-3",
										children: [
											l.jsx("i", {
												className: "fa-solid fa-calendar-days text-primary",
											}),
											"Schedule Calendar",
										],
									}),
									l.jsx("p", {
										className: "text-base-content/70 mt-1",
										children: "Visualize your message schedule.",
									}),
								],
							}),
							l.jsxs(ue, {
								to: "/compose",
								className: "btn btn-primary gap-2 w-full sm:w-auto",
								children: [
									l.jsx("i", { className: "fa-solid fa-plus" }),
									"Schedule New",
								],
							}),
						],
					}),
					r &&
						l.jsxs("div", {
							className: "alert alert-error mb-6",
							children: [
								l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
								l.jsx("span", { children: r }),
								l.jsx("button", {
									className: "btn btn-sm btn-ghost",
									onClick: () => o(null),
									children: l.jsx("i", { className: "fa-solid fa-xmark" }),
								}),
							],
						}),
					l.jsx("div", {
						className:
							"card bg-base-100 shadow-xl border border-base-200 animate-fade-in-up",
						children: l.jsx("div", {
							className: "card-body p-4 sm:p-6",
							children: l.jsx("div", {
								ref: e,
								className: "w-full min-h-[600px] sm:min-h-[800px]",
							}),
						}),
					}),
					l.jsxs("dialog", {
						ref: t,
						className: "modal",
						children: [
							l.jsxs("div", {
								className: "modal-box max-w-2xl",
								children: [
									l.jsxs("h3", {
										className: "font-bold text-lg mb-4 flex items-center gap-2",
										children: [
											l.jsx("i", {
												className: "fa-solid fa-calendar-day text-primary",
											}),
											l.jsx("span", { children: fj(s) }),
										],
									}),
									l.jsx("div", {
										className: "mb-4 flex items-center gap-2",
										children: l.jsxs("span", {
											className: "badge badge-primary badge-lg",
											children: [i.length, " scheduled"],
										}),
									}),
									l.jsxs("div", {
										className: "space-y-3 max-h-[60vh] overflow-y-auto pr-2",
										children: [
											i.map((u) => {
												const h = u.extendedProps || {};
												return l.jsx(
													"div",
													{
														className:
															"card bg-base-200 shadow-sm hover:shadow-md transition-shadow",
														children: l.jsx("div", {
															className: "card-body p-4",
															children: l.jsxs("div", {
																className:
																	"flex items-start justify-between gap-4",
																children: [
																	l.jsxs("div", {
																		className: "flex-1 min-w-0",
																		children: [
																			l.jsxs("div", {
																				className:
																					"flex items-center gap-2 mb-2",
																				children: [
																					l.jsx("i", {
																						className: `fa-solid ${h.isGroup ? "fa-users" : "fa-user"} text-primary`,
																					}),
																					l.jsx("span", {
																						className: "font-semibold truncate",
																						children: h.recipient || "Unknown",
																					}),
																					l.jsx("span", {
																						className: `badge badge-xs ${h.isGroup ? "badge-secondary" : "badge-ghost"}`,
																						children: h.isGroup
																							? "Group"
																							: "Contact",
																					}),
																				],
																			}),
																			l.jsxs("div", {
																				className:
																					"flex items-center gap-3 text-sm text-base-content/70",
																				children: [
																					l.jsxs("span", {
																						className:
																							"flex items-center gap-1",
																						children: [
																							l.jsx("i", {
																								className: "fa-solid fa-clock",
																							}),
																							l.jsx("span", {
																								children: dj(u.start),
																							}),
																						],
																					}),
																					l.jsx("span", {
																						className:
																							"badge badge-outline badge-sm uppercase",
																						children: h.messageType,
																					}),
																					l.jsx("span", {
																						className: `badge badge-sm ${mj(h.status) || ""}`,
																						children: h.status,
																					}),
																				],
																			}),
																			h.messageText &&
																				l.jsx("p", {
																					className:
																						"text-sm text-base-content/60 mt-2 line-clamp-2",
																					children: h.messageText,
																				}),
																		],
																	}),
																	l.jsxs(ue, {
																		to: "/scheduled",
																		className:
																			"btn btn-sm btn-primary gap-1 shrink-0",
																		children: [
																			l.jsx("i", {
																				className: "fa-solid fa-eye",
																			}),
																			"View",
																		],
																	}),
																],
															}),
														}),
													},
													u.id,
												);
											}),
											i.length === 0 &&
												l.jsxs("div", {
													className: "text-center py-8 text-base-content/50",
													children: [
														l.jsx("i", {
															className:
																"fa-solid fa-calendar-xmark text-4xl mb-2",
														}),
														l.jsx("p", {
															children: "No scheduled messages for this day.",
														}),
													],
												}),
										],
									}),
									l.jsx("div", {
										className: "modal-action",
										children: l.jsx("form", {
											method: "dialog",
											children: l.jsxs("button", {
												className: "btn btn-ghost gap-2",
												children: [
													l.jsx("i", { className: "fa-solid fa-xmark" }),
													"Close",
												],
											}),
										}),
									}),
								],
							}),
							l.jsx("form", {
								method: "dialog",
								className: "modal-backdrop",
								children: l.jsx("button", { children: "close" }),
							}),
						],
					}),
				],
			}),
		})
	);
}
const pj = {
		image: "Supports: JPG, PNG, GIF, WebP",
		video: "Supports: MP4, WebM, QuickTime",
		audio: "Supports: MP3, WAV, OGG, M4A",
		document: "Supports: PDF, Word, Excel, Text",
	},
	xj = {
		image: "image/*",
		video: "video/*",
		audio: "audio/*",
		document: ".pdf,.doc,.docx,.xls,.xlsx,.txt",
	},
	gj = {
		text: "fa-message",
		image: "fa-image",
		video: "fa-video",
		audio: "fa-music",
		document: "fa-file-alt",
	};
function bj() {
	const e = f.useRef(null),
		t = f.useRef(null),
		[a, s] = f.useState([]),
		[n, i] = f.useState(null),
		[c, r] = f.useState(!0),
		[o, u] = f.useState(""),
		[h, m] = f.useState("text"),
		[x, g] = f.useState(""),
		[N, E] = f.useState(null),
		[j, d] = f.useState(!1),
		[p, b] = f.useState(null);
	async function v() {
		r(!0);
		try {
			const z = await (
				await Z("/api/simple-templates", {
					headers: { Accept: "application/json" },
				})
			).json();
			if (!z.success) throw new Error(z.error || "Failed to load templates");
			s(z.data.templates || []);
		} catch (S) {
			i(S.message || "Failed to load templates");
		} finally {
			r(!1);
		}
	}
	f.useEffect(() => {
		v();
	}, []);
	function R() {
		var S;
		u(""), m("text"), g(""), E(null), (S = e.current) == null || S.showModal();
	}
	function T(S) {
		const z = t.current;
		if (!z) return;
		const H = z.selectionStart,
			w = `{{${S}}}`,
			Y = `${x.slice(0, H)}${w}${x.slice(H)}`;
		g(Y),
			requestAnimationFrame(() => {
				z.focus(), z.setSelectionRange(H + w.length, H + w.length);
			});
	}
	async function D(S) {
		var z;
		S.preventDefault(), d(!0), i(null);
		try {
			const H = new FormData();
			H.append("title", o),
				H.append("type", h),
				H.append("content", x),
				N && H.append("media", N);
			const Y = await (
				await Z("/api/simple-templates", {
					method: "POST",
					headers: { Accept: "application/json" },
					body: H,
				})
			).json();
			if (!Y.success) throw new Error(Y.error || "Failed to save template");
			(z = e.current) == null || z.close(), await v();
		} catch (H) {
			i(H.message || "Failed to save template");
		} finally {
			d(!1);
		}
	}
	async function L(S) {
		if (window.confirm("Delete this template?")) {
			i(null);
			try {
				const H = await (
					await Z(`/api/simple-templates/${S}`, { method: "DELETE" })
				).json();
				if (!H.success) throw new Error(H.error || "Failed to delete template");
				s((w) => w.filter((Y) => Y.id !== S));
			} catch (z) {
				i(z.message || "Failed to delete template");
			}
		}
	}
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			children: [
				l.jsxs("div", {
					className:
						"flex flex-col sm:flex-row justify-between items-center gap-4 mb-6",
					children: [
						l.jsxs("div", {
							children: [
								l.jsxs("h1", {
									className: "text-3xl font-bold flex items-center gap-3",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-file-lines text-primary",
										}),
										"Message Templates",
									],
								}),
								l.jsx("p", {
									className: "text-base-content/70 mt-1",
									children: "Save frequent messages for quick access.",
								}),
							],
						}),
						l.jsxs("button", {
							className: "btn btn-primary gap-2",
							onClick: R,
							children: [
								l.jsx("i", { className: "fa-solid fa-plus" }),
								"New Template",
							],
						}),
					],
				}),
				n &&
					l.jsxs("div", {
						className: "alert alert-error mb-6",
						children: [
							l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
							l.jsx("span", { children: n }),
						],
					}),
				l.jsxs("div", {
					className: "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6",
					children: [
						!c &&
							a.length === 0 &&
							l.jsxs("div", {
								className:
									"col-span-full text-center py-12 bg-base-100 rounded-xl shadow-sm border border-base-300 animate-fade-in-up",
								children: [
									l.jsx("i", {
										className:
											"fa-solid fa-file-circle-plus text-6xl text-base-content/20 mb-4",
									}),
									l.jsx("h3", {
										className: "text-lg font-bold",
										children: "No templates yet",
									}),
									l.jsx("p", {
										className: "text-base-content/60 mt-2",
										children: "Create your first template to get started.",
									}),
									l.jsxs("button", {
										className: "btn btn-primary mt-4 gap-2",
										onClick: R,
										children: [
											l.jsx("i", { className: "fa-solid fa-plus" }),
											"Create Template",
										],
									}),
								],
							}),
						a.map((S, z) =>
							l.jsx(
								"div",
								{
									className:
										"card bg-base-100 shadow-xl hover:shadow-2xl transition-all duration-300 border border-base-200 card-hover animate-fade-in-up",
									style: { animationDelay: `${z * 0.05}s` },
									children: l.jsxs("div", {
										className: "card-body",
										children: [
											l.jsxs("div", {
												className: "flex justify-between items-start",
												children: [
													l.jsxs("div", {
														className: "badge badge-outline gap-1",
														children: [
															l.jsx("i", {
																className: `fa-solid ${gj[S.type] || "fa-file"}`,
															}),
															S.type,
														],
													}),
													l.jsxs("div", {
														className: `dropdown dropdown-end${p === S.id ? " dropdown-open" : ""}`,
														children: [
															l.jsx("button", {
																type: "button",
																className: "btn btn-ghost btn-xs btn-circle",
																onClick: () =>
																	b((H) => (H === S.id ? null : S.id)),
																children: l.jsx("i", {
																	className: "fa-solid fa-ellipsis-vertical",
																}),
															}),
															l.jsx("ul", {
																className:
																	"dropdown-content z-10 menu p-2 shadow-lg bg-base-100 rounded-box w-40 border border-base-200",
																children: l.jsx("li", {
																	children: l.jsxs("button", {
																		className: "text-error gap-2",
																		onClick: () => L(S.id),
																		children: [
																			l.jsx("i", {
																				className: "fa-solid fa-trash",
																			}),
																			"Delete",
																		],
																	}),
																}),
															}),
														],
													}),
												],
											}),
											l.jsx("h2", {
												className: "card-title mt-2",
												children: S.title,
											}),
											l.jsx("p", {
												className:
													"text-base-content/70 line-clamp-3 text-sm flex-grow bg-base-200 p-3 rounded-lg mt-2 font-mono",
												children: S.content,
											}),
											l.jsxs("div", {
												className:
													"card-actions justify-between items-center mt-4",
												children: [
													l.jsxs("span", {
														className: "text-xs text-base-content/50",
														children: [
															l.jsx("i", {
																className: "fa-regular fa-clock mr-1",
															}),
															new Date(S.created_at).toLocaleDateString(),
														],
													}),
													l.jsxs("button", {
														className: "btn btn-sm btn-outline gap-2",
														onClick: () =>
															navigator.clipboard.writeText(S.content),
														children: [
															l.jsx("i", { className: "fa-regular fa-copy" }),
															"Copy",
														],
													}),
												],
											}),
										],
									}),
								},
								S.id,
							),
						),
					],
				}),
				l.jsxs("dialog", {
					ref: e,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box w-11/12 max-w-2xl",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-file-circle-plus text-primary",
										}),
										"Create New Template",
									],
								}),
								l.jsxs("form", {
									className: "space-y-4",
									onSubmit: D,
									children: [
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-heading text-base-content/50",
															}),
															"Title",
														],
													}),
												}),
												l.jsx("input", {
													type: "text",
													className: "input input-bordered w-full",
													placeholder: "e.g. Welcome Message",
													value: o,
													onChange: (S) => u(S.target.value),
													required: !0,
												}),
											],
										}),
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-tag text-base-content/50",
															}),
															"Message Type",
														],
													}),
												}),
												l.jsxs("select", {
													className: "select select-bordered w-full",
													value: h,
													onChange: (S) => m(S.target.value),
													children: [
														l.jsx("option", {
															value: "text",
															children: "Text",
														}),
														l.jsx("option", {
															value: "image",
															children: "Image",
														}),
														l.jsx("option", {
															value: "video",
															children: "Video",
														}),
														l.jsx("option", {
															value: "audio",
															children: "Audio",
														}),
														l.jsx("option", {
															value: "document",
															children: "Document",
														}),
													],
												}),
											],
										}),
										h !== "text" &&
											l.jsxs("div", {
												className: "form-control",
												children: [
													l.jsx("label", {
														className: "label",
														children: l.jsxs("span", {
															className: "label-text flex items-center gap-2",
															children: [
																l.jsx("i", {
																	className:
																		"fa-solid fa-cloud-arrow-up text-base-content/50",
																}),
																"Media File",
															],
														}),
													}),
													l.jsx("input", {
														type: "file",
														className: "file-input file-input-bordered w-full",
														accept: xj[h],
														onChange: (S) => {
															var z;
															return E(
																((z = S.target.files) == null
																	? void 0
																	: z[0]) || null,
															);
														},
													}),
													l.jsx("label", {
														className: "label",
														children: l.jsx("span", {
															className: "label-text-alt opacity-70",
															children: pj[h],
														}),
													}),
												],
											}),
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsxs("label", {
													className: "label",
													children: [
														l.jsxs("span", {
															className: "label-text flex items-center gap-2",
															children: [
																l.jsx("i", {
																	className:
																		"fa-solid fa-align-left text-base-content/50",
																}),
																h === "text" ? "Content" : "Caption",
															],
														}),
														l.jsxs("span", {
															className: "flex items-center gap-2",
															children: [
																l.jsxs("span", {
																	className: "dropdown dropdown-end",
																	children: [
																		l.jsxs("button", {
																			type: "button",
																			className:
																				"btn btn-xs btn-ghost gap-1 font-normal text-primary",
																			children: [
																				l.jsx("i", {
																					className: "fa-solid fa-code",
																				}),
																				" Insert Variable",
																			],
																		}),
																		l.jsxs("ul", {
																			className:
																				"dropdown-content z-[1] menu p-2 shadow bg-base-100 rounded-box w-52 border border-base-200",
																			children: [
																				l.jsx("li", {
																					children: l.jsx("button", {
																						type: "button",
																						onClick: () => T("name"),
																						children: "Name",
																					}),
																				}),
																				l.jsx("li", {
																					children: l.jsx("button", {
																						type: "button",
																						onClick: () => T("phone"),
																						children: "Phone Number",
																					}),
																				}),
																				l.jsx("li", {
																					children: l.jsx("button", {
																						type: "button",
																						onClick: () => T("email"),
																						children: "Email",
																					}),
																				}),
																				l.jsx("li", {
																					children: l.jsx("button", {
																						type: "button",
																						onClick: () => T("custom"),
																						children: "Custom...",
																					}),
																				}),
																			],
																		}),
																	],
																}),
																l.jsx("span", {
																	className: "label-text-alt text-info tooltip",
																	"data-tip":
																		"Use {{variable}} for dynamic content. Click 'Insert Variable' to add.",
																	children: l.jsx("i", {
																		className: "fa-solid fa-circle-question",
																	}),
																}),
															],
														}),
													],
												}),
												l.jsx("textarea", {
													ref: t,
													className:
														"textarea textarea-bordered h-40 text-sm leading-relaxed font-mono",
													placeholder:
														h === "text"
															? "Type your message... e.g. Hello {{name}}, your order is ready!"
															: "Add a caption for the media...",
													value: x,
													onChange: (S) => g(S.target.value),
													required: !0,
												}),
											],
										}),
										l.jsxs("div", {
											className: "modal-action",
											children: [
												l.jsx("button", {
													type: "button",
													className: "btn",
													onClick: () => {
														var S;
														return (S = e.current) == null ? void 0 : S.close();
													},
													children: "Cancel",
												}),
												l.jsx("button", {
													type: "submit",
													className: "btn btn-primary gap-2",
													disabled: j,
													children: j
														? l.jsx("span", {
																className: "loading loading-spinner loading-sm",
															})
														: l.jsxs(l.Fragment, {
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-check",
																	}),
																	"Save Template",
																],
															}),
												}),
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
			],
		}),
	});
}
const yj = {
		success: "alert-success",
		error: "alert-error",
		warning: "alert-warning",
		info: "alert-info",
	},
	yf = {
		success: "fa-circle-check",
		error: "fa-circle-xmark",
		warning: "fa-triangle-exclamation",
		info: "fa-circle-info",
	};
function nc() {
	const [e, t] = f.useState([]),
		a = f.useRef(0),
		s = f.useCallback((i) => {
			t((c) => c.filter((r) => r.id !== i));
		}, []),
		n = f.useCallback(
			(i, c = "info") => {
				if (!i) return;
				const r = a.current++;
				t((o) => [...o, { id: r, message: i, type: c }]),
					window.setTimeout(() => s(r), 4e3);
			},
			[s],
		);
	return { toasts: e, notify: n, dismiss: s };
}
function ic({ toasts: e, onDismiss: t }) {
	return e != null && e.length
		? l.jsx("div", {
				className: "toast toast-end z-[9999] max-w-[90vw]",
				children: e.map((a) =>
					l.jsxs(
						"div",
						{
							className: `alert ${yj[a.type] || "alert-info"} shadow-lg`,
							children: [
								l.jsx("i", { className: `fa-solid ${yf[a.type] || yf.info}` }),
								l.jsx("span", {
									className: "text-sm break-words",
									children: a.message,
								}),
								l.jsx("button", {
									type: "button",
									className: "btn btn-xs btn-ghost",
									onClick: () => t(a.id),
									"aria-label": "Dismiss",
									children: l.jsx("i", { className: "fa-solid fa-xmark" }),
								}),
							],
						},
						a.id,
					),
				),
			})
		: null;
}
const vf = {
		name: "",
		expiresIn: "",
		maxRequests: "",
		rateLimit: 100,
		password: "",
	},
	vj = { name: "", maxRequests: "", rateLimit: "" };
function fs(e, t) {
	var a;
	return (
		((a = e == null ? void 0 : e.error) == null ? void 0 : a.message) ||
		(e == null ? void 0 : e.error) ||
		t
	);
}
function jj() {
	const e = f.useRef(null),
		t = f.useRef(null),
		a = f.useRef(null),
		[s, n] = f.useState([]),
		[i, c] = f.useState(vf),
		[r, o] = f.useState(vj),
		[u, h] = f.useState(null),
		[m, x] = f.useState(""),
		[g, N] = f.useState(!1),
		[E, j] = f.useState(!1),
		[d, p] = f.useState(""),
		[b, v] = f.useState(""),
		[R, T] = f.useState(!1),
		[D, L] = f.useState(null),
		{ toasts: S, notify: z, dismiss: H } = nc();
	f.useEffect(() => {
		if (D === null) return;
		const M = () => L(null);
		return (
			window.addEventListener("click", M),
			() => window.removeEventListener("click", M)
		);
	}, [D]);
	async function w() {
		try {
			const K = await (await Z("/api/auth/tokens")).json();
			if (!K.success) throw new Error(fs(K, "Failed to load API keys"));
			n(K.data || []);
		} catch (M) {
			p(M.message);
		}
	}
	f.useEffect(() => {
		w();
	}, []);
	function Y() {
		var M;
		c(vf), p(""), (M = e.current) == null || M.showModal();
	}
	async function q(M) {
		var K, ne;
		M.preventDefault(), N(!0), p("");
		try {
			const ae = {
					name: i.name,
					expiresIn: i.expiresIn ? parseInt(i.expiresIn, 10) : null,
					maxRequests: i.maxRequests ? parseInt(i.maxRequests, 10) : null,
					rateLimit: i.rateLimit ? parseInt(i.rateLimit, 10) : 100,
					password: i.password,
				},
				Ye = await (
					await Z("/api/auth/tokens", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(ae),
					})
				).json();
			if (!Ye.success) throw new Error(fs(Ye, "Failed to create token"));
			x(Ye.data.token),
				(K = e.current) == null || K.close(),
				(ne = a.current) == null || ne.showModal();
		} catch (ae) {
			p(ae.message);
		} finally {
			N(!1);
		}
	}
	async function Q(M) {
		var K;
		j(!0), v(""), h(M);
		try {
			const ae = await (await Z(`/api/auth/tokens/${M}`)).json();
			if (!ae.success) throw new Error(fs(ae, "Failed to load token"));
			const fe = ae.data;
			o({
				name: fe.name || "",
				maxRequests: fe.max_requests || "",
				rateLimit: fe.rate_limit || "",
			}),
				(K = t.current) == null || K.showModal();
		} catch (ne) {
			z(ne.message, "error");
		} finally {
			j(!1);
		}
	}
	async function U(M) {
		var K;
		M.preventDefault(), j(!0), v("");
		try {
			const ne = {
					name: r.name,
					maxRequests: r.maxRequests ? parseInt(r.maxRequests, 10) : null,
					rateLimit: r.rateLimit ? parseInt(r.rateLimit, 10) : 100,
				},
				fe = await (
					await Z(`/api/auth/tokens/${u}`, {
						method: "PATCH",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(ne),
					})
				).json();
			if (!fe.success) throw new Error(fs(fe, "Failed to update token"));
			(K = t.current) == null || K.close(), await w();
		} catch (ne) {
			v(ne.message);
		} finally {
			j(!1);
		}
	}
	async function _(M, K) {
		var ne;
		if (
			window.confirm(
				`Regenerate the API key "${K}"? The current key will stop working immediately.`,
			)
		)
			try {
				const fe = await (
					await Z(`/api/auth/tokens/${M}/regenerate`, { method: "POST" })
				).json();
				if (!fe.success) throw new Error(fs(fe, "Failed to regenerate token"));
				x(fe.data.token), (ne = a.current) == null || ne.showModal();
			} catch (ae) {
				z(ae.message, "error");
			}
	}
	async function k(M, K) {
		if (
			window.confirm(
				`Permanently delete the API key "${K}"? This cannot be undone.`,
			)
		)
			try {
				const ae = await (
					await Z(`/api/auth/tokens/${M}`, { method: "DELETE" })
				).json();
				if (!ae.success) throw new Error(fs(ae, "Failed to delete token"));
				await w();
			} catch (ne) {
				z(ne.message, "error");
			}
	}
	async function V() {
		await navigator.clipboard.writeText(m),
			T(!0),
			window.setTimeout(() => T(!1), 2e3);
	}
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			children: [
				l.jsxs("div", {
					className:
						"flex flex-col sm:flex-row justify-between items-center gap-4 mb-6",
					children: [
						l.jsxs("div", {
							children: [
								l.jsxs("h1", {
									className: "text-3xl font-bold flex items-center gap-3",
									children: [
										l.jsx("i", { className: "fa-solid fa-key text-primary" }),
										"API Access",
									],
								}),
								l.jsx("p", {
									className: "text-base-content/70 mt-1",
									children: "Manage API keys for external application access.",
								}),
							],
						}),
						l.jsxs("button", {
							className: "btn btn-primary gap-2",
							onClick: Y,
							children: [
								l.jsx("i", { className: "fa-solid fa-plus" }),
								"New API Key",
							],
						}),
					],
				}),
				d &&
					l.jsxs("div", {
						className: "alert alert-error mb-6",
						children: [
							l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
							l.jsx("span", { children: d }),
						],
					}),
				l.jsx("div", {
					className: "card bg-base-100 shadow-xl border border-base-200",
					children: l.jsx("div", {
						className: "overflow-visible",
						children: l.jsxs("table", {
							className: "table",
							children: [
								l.jsx("thead", {
									children: l.jsxs("tr", {
										children: [
											l.jsx("th", { children: "Name" }),
											l.jsx("th", { children: "Token Prefix" }),
											l.jsx("th", { children: "Created" }),
											l.jsx("th", { children: "Expires" }),
											l.jsx("th", { children: "Usage" }),
											l.jsx("th", { children: "Status" }),
											l.jsx("th", { children: "Actions" }),
										],
									}),
								}),
								l.jsxs("tbody", {
									children: [
										s.length === 0 &&
											l.jsx("tr", {
												children: l.jsxs("td", {
													colSpan: "7",
													className: "text-center py-8 text-base-content/60",
													children: [
														l.jsx("i", {
															className:
																"fa-solid fa-key text-4xl mb-2 block opacity-20",
														}),
														"No API keys found.",
													],
												}),
											}),
										s.map((M) =>
											l.jsxs(
												"tr",
												{
													className: "hover",
													children: [
														l.jsx("td", {
															className: "font-bold",
															children: M.name,
														}),
														l.jsx("td", {
															className: "font-mono text-xs",
															children: M.key_prefix || "N/A",
														}),
														l.jsx("td", {
															className: "text-sm",
															children: new Date(
																M.created_at,
															).toLocaleDateString(),
														}),
														l.jsx("td", {
															className: "text-sm",
															children: M.expires_at
																? new Date(M.expires_at).toLocaleDateString()
																: "Never",
														}),
														l.jsx("td", {
															children: l.jsxs("div", {
																className: "flex flex-col gap-1",
																children: [
																	l.jsxs("span", {
																		className: "badge badge-sm badge-ghost",
																		children: [
																			M.usage_count,
																			" / ",
																			M.max_requests || "∞",
																			" reqs",
																		],
																	}),
																	M.rate_limit &&
																		l.jsxs("span", {
																			className: "text-xs opacity-70",
																			children: [M.rate_limit, "/min"],
																		}),
																],
															}),
														}),
														l.jsx("td", {
															children: M.is_active
																? l.jsxs("span", {
																		className:
																			"badge badge-success badge-sm gap-1",
																		children: [
																			l.jsx("i", {
																				className: "fa-solid fa-check",
																			}),
																			" Active",
																		],
																	})
																: l.jsxs("span", {
																		className:
																			"badge badge-error badge-sm gap-1",
																		children: [
																			l.jsx("i", {
																				className: "fa-solid fa-ban",
																			}),
																			" Revoked",
																		],
																	}),
														}),
														l.jsx("td", {
															children: l.jsxs("div", {
																className: `dropdown dropdown-end${D === M.id ? " dropdown-open" : ""}`,
																children: [
																	l.jsx("button", {
																		type: "button",
																		className:
																			"btn btn-ghost btn-xs btn-circle",
																		onClick: (K) => {
																			K.stopPropagation(),
																				L(D === M.id ? null : M.id);
																		},
																		children: l.jsx("i", {
																			className:
																				"fa-solid fa-ellipsis-vertical",
																		}),
																	}),
																	l.jsxs("ul", {
																		className:
																			"dropdown-content z-50 menu p-2 shadow bg-base-100 rounded-box w-44 border border-base-200",
																		onClick: (K) => K.stopPropagation(),
																		children: [
																			M.is_active &&
																				l.jsxs(l.Fragment, {
																					children: [
																						l.jsx("li", {
																							children: l.jsxs("button", {
																								className: "gap-2",
																								onClick: () => Q(M.id),
																								children: [
																									l.jsx("i", {
																										className:
																											"fa-solid fa-pen",
																									}),
																									" Edit Settings",
																								],
																							}),
																						}),
																						l.jsx("li", {
																							children: l.jsxs("button", {
																								className: "gap-2 text-warning",
																								onClick: () => _(M.id, M.name),
																								children: [
																									l.jsx("i", {
																										className:
																											"fa-solid fa-rotate",
																									}),
																									" Regenerate Key",
																								],
																							}),
																						}),
																					],
																				}),
																			l.jsx("li", {
																				children: l.jsxs("button", {
																					className: "text-error gap-2",
																					onClick: () => k(M.id, M.name),
																					children: [
																						l.jsx("i", {
																							className: "fa-solid fa-trash",
																						}),
																						" Delete",
																					],
																				}),
																			}),
																		],
																	}),
																],
															}),
														}),
													],
												},
												M.id,
											),
										),
									],
								}),
							],
						}),
					}),
				}),
				l.jsxs("dialog", {
					ref: e,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsx("h3", {
									className: "font-bold text-lg mb-4",
									children: "Create New API Key",
								}),
								l.jsxs("form", {
									onSubmit: q,
									children: [
										l.jsxs("div", {
											className: "space-y-4",
											children: [
												l.jsx(ma, {
													label: "Name",
													required: !0,
													value: i.name,
													onChange: (M) => c({ ...i, name: M }),
													placeholder: "e.g. Mobile App",
												}),
												l.jsxs("div", {
													className: "grid grid-cols-2 gap-4",
													children: [
														l.jsx(ma, {
															label: "Expires In (Days)",
															type: "number",
															value: i.expiresIn,
															onChange: (M) => c({ ...i, expiresIn: M }),
															placeholder: "Empty = Never",
														}),
														l.jsx(ma, {
															label: "Max Requests",
															type: "number",
															value: i.maxRequests,
															onChange: (M) => c({ ...i, maxRequests: M }),
															placeholder: "Empty = Unlimited",
														}),
													],
												}),
												l.jsx(ma, {
													label: "Rate Limit (req/min)",
													type: "number",
													value: i.rateLimit,
													onChange: (M) => c({ ...i, rateLimit: M }),
													placeholder: "Default: 100",
												}),
												l.jsx(ma, {
													label: "Admin Password",
													type: "password",
													required: !0,
													value: i.password,
													onChange: (M) => c({ ...i, password: M }),
													placeholder: "Required for verification",
													icon: "fa-lock text-warning",
												}),
											],
										}),
										l.jsxs("div", {
											className: "modal-action",
											children: [
												l.jsx("button", {
													type: "button",
													className: "btn",
													onClick: () => {
														var M;
														return (M = e.current) == null ? void 0 : M.close();
													},
													children: "Cancel",
												}),
												l.jsxs("button", {
													type: "submit",
													className: "btn btn-primary",
													disabled: g,
													children: [
														g &&
															l.jsx("span", {
																className: "loading loading-spinner",
															}),
														"Create",
													],
												}),
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: t,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsx("h3", {
									className: "font-bold text-lg mb-4",
									children: "Edit API Key Settings",
								}),
								l.jsxs("form", {
									onSubmit: U,
									children: [
										l.jsxs("div", {
											className: "space-y-4",
											children: [
												l.jsx(ma, {
													label: "Name",
													required: !0,
													value: r.name,
													onChange: (M) => o({ ...r, name: M }),
												}),
												l.jsxs("div", {
													className: "grid grid-cols-2 gap-4",
													children: [
														l.jsx(ma, {
															label: "Max Requests",
															type: "number",
															value: r.maxRequests,
															onChange: (M) => o({ ...r, maxRequests: M }),
															placeholder: "Unlimited",
														}),
														l.jsx(ma, {
															label: "Rate Limit (req/min)",
															type: "number",
															value: r.rateLimit,
															onChange: (M) => o({ ...r, rateLimit: M }),
														}),
													],
												}),
												b &&
													l.jsx("label", {
														className: "label",
														children: l.jsx("span", {
															className: "label-text-alt text-error",
															children: b,
														}),
													}),
											],
										}),
										l.jsxs("div", {
											className: "modal-action",
											children: [
												l.jsx("button", {
													type: "button",
													className: "btn",
													onClick: () => {
														var M;
														return (M = t.current) == null ? void 0 : M.close();
													},
													children: "Cancel",
												}),
												l.jsxs("button", {
													type: "submit",
													className: "btn btn-primary",
													disabled: E,
													children: [
														E &&
															l.jsx("span", {
																className: "loading loading-spinner",
															}),
														"Save Changes",
													],
												}),
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: a,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box border border-success",
							children: [
								l.jsxs("h3", {
									className:
										"font-bold text-lg text-success flex items-center gap-2",
									children: [
										l.jsx("i", { className: "fa-solid fa-check-circle" }),
										" API Key Created",
									],
								}),
								l.jsxs("p", {
									className: "py-4 text-sm",
									children: [
										"Please copy this key immediately. It will ",
										l.jsx("strong", { children: "NOT" }),
										" be shown again.",
									],
								}),
								l.jsxs("div", {
									className:
										"bg-base-200 p-4 rounded-lg flex items-center gap-2 relative group",
									children: [
										l.jsx("code", {
											className: "font-mono text-sm break-all flex-1 pr-5",
											children: m,
										}),
										l.jsx("button", {
											className:
												"btn btn-square btn-sm btn-ghost absolute right-2 top-2",
											onClick: V,
											children: l.jsx("i", {
												className: `fa-solid ${R ? "fa-check text-success" : "fa-copy"}`,
											}),
										}),
									],
								}),
								l.jsx("div", {
									className: "modal-action",
									children: l.jsx("button", {
										className: "btn",
										onClick: () => {
											var M;
											(M = a.current) == null || M.close(), w();
										},
										children: "Done",
									}),
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { onClick: w, children: "close" }),
						}),
					],
				}),
				l.jsx(ic, { toasts: S, onDismiss: H }),
			],
		}),
	});
}
function ma({
	label: e,
	type: t = "text",
	value: a,
	onChange: s,
	placeholder: n,
	required: i,
	icon: c,
}) {
	return l.jsxs("div", {
		className: "form-control",
		children: [
			l.jsx("label", {
				className: "label",
				children: l.jsxs("span", {
					className: "label-text",
					children: [c && l.jsx("i", { className: `fa-solid ${c} mr-2` }), e],
				}),
			}),
			l.jsx("input", {
				type: t,
				className: "input input-bordered",
				value: a,
				onChange: (r) => s(r.target.value),
				placeholder: n,
				required: i,
			}),
		],
	});
}
const qt = Object.create(null);
qt.open = "0";
qt.close = "1";
qt.ping = "2";
qt.pong = "3";
qt.message = "4";
qt.upgrade = "5";
qt.noop = "6";
const ei = Object.create(null);
Object.keys(qt).forEach((e) => {
	ei[qt[e]] = e;
});
const xo = { type: "error", data: "parser error" },
	sx =
		typeof Blob == "function" ||
		(typeof Blob < "u" &&
			Object.prototype.toString.call(Blob) === "[object BlobConstructor]"),
	lx = typeof ArrayBuffer == "function",
	nx = (e) =>
		typeof ArrayBuffer.isView == "function"
			? ArrayBuffer.isView(e)
			: e && e.buffer instanceof ArrayBuffer,
	Ou = ({ type: e, data: t }, a, s) =>
		sx && t instanceof Blob
			? a
				? s(t)
				: jf(t, s)
			: lx && (t instanceof ArrayBuffer || nx(t))
				? a
					? s(t)
					: jf(new Blob([t]), s)
				: s(qt[e] + (t || "")),
	jf = (e, t) => {
		const a = new FileReader();
		return (
			(a.onload = () => {
				const s = a.result.split(",")[1];
				t("b" + (s || ""));
			}),
			a.readAsDataURL(e)
		);
	};
function Nf(e) {
	return e instanceof Uint8Array
		? e
		: e instanceof ArrayBuffer
			? new Uint8Array(e)
			: new Uint8Array(e.buffer, e.byteOffset, e.byteLength);
}
let ur;
function Nj(e, t) {
	if (sx && e.data instanceof Blob)
		return e.data.arrayBuffer().then(Nf).then(t);
	if (lx && (e.data instanceof ArrayBuffer || nx(e.data))) return t(Nf(e.data));
	Ou(e, !1, (a) => {
		ur || (ur = new TextEncoder()), t(ur.encode(a));
	});
}
const Sf = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
	jl = typeof Uint8Array > "u" ? [] : new Uint8Array(256);
for (let e = 0; e < Sf.length; e++) jl[Sf.charCodeAt(e)] = e;
const Sj = (e) => {
		let t = e.length * 0.75,
			a = e.length,
			s,
			n = 0,
			i,
			c,
			r,
			o;
		e[e.length - 1] === "=" && (t--, e[e.length - 2] === "=" && t--);
		const u = new ArrayBuffer(t),
			h = new Uint8Array(u);
		for (s = 0; s < a; s += 4)
			(i = jl[e.charCodeAt(s)]),
				(c = jl[e.charCodeAt(s + 1)]),
				(r = jl[e.charCodeAt(s + 2)]),
				(o = jl[e.charCodeAt(s + 3)]),
				(h[n++] = (i << 2) | (c >> 4)),
				(h[n++] = ((c & 15) << 4) | (r >> 2)),
				(h[n++] = ((r & 3) << 6) | (o & 63));
		return u;
	},
	wj = typeof ArrayBuffer == "function",
	Du = (e, t) => {
		if (typeof e != "string") return { type: "message", data: ix(e, t) };
		const a = e.charAt(0);
		return a === "b"
			? { type: "message", data: Ej(e.substring(1), t) }
			: ei[a]
				? e.length > 1
					? { type: ei[a], data: e.substring(1) }
					: { type: ei[a] }
				: xo;
	},
	Ej = (e, t) => {
		if (wj) {
			const a = Sj(e);
			return ix(a, t);
		} else return { base64: !0, data: e };
	},
	ix = (e, t) => {
		switch (t) {
			case "blob":
				return e instanceof Blob ? e : new Blob([e]);
			case "arraybuffer":
			default:
				return e instanceof ArrayBuffer ? e : e.buffer;
		}
	},
	cx = "",
	Cj = (e, t) => {
		const a = e.length,
			s = new Array(a);
		let n = 0;
		e.forEach((i, c) => {
			Ou(i, !1, (r) => {
				(s[c] = r), ++n === a && t(s.join(cx));
			});
		});
	},
	Tj = (e, t) => {
		const a = e.split(cx),
			s = [];
		for (let n = 0; n < a.length; n++) {
			const i = Du(a[n], t);
			if ((s.push(i), i.type === "error")) break;
		}
		return s;
	};
function _j() {
	return new TransformStream({
		transform(e, t) {
			Nj(e, (a) => {
				const s = a.length;
				let n;
				if (s < 126)
					(n = new Uint8Array(1)), new DataView(n.buffer).setUint8(0, s);
				else if (s < 65536) {
					n = new Uint8Array(3);
					const i = new DataView(n.buffer);
					i.setUint8(0, 126), i.setUint16(1, s);
				} else {
					n = new Uint8Array(9);
					const i = new DataView(n.buffer);
					i.setUint8(0, 127), i.setBigUint64(1, BigInt(s));
				}
				e.data && typeof e.data != "string" && (n[0] |= 128),
					t.enqueue(n),
					t.enqueue(a);
			});
		},
	});
}
let dr;
function zn(e) {
	return e.reduce((t, a) => t + a.length, 0);
}
function Un(e, t) {
	if (e[0].length === t) return e.shift();
	const a = new Uint8Array(t);
	let s = 0;
	for (let n = 0; n < t; n++)
		(a[n] = e[0][s++]), s === e[0].length && (e.shift(), (s = 0));
	return e.length && s < e[0].length && (e[0] = e[0].slice(s)), a;
}
function Aj(e, t) {
	dr || (dr = new TextDecoder());
	const a = [];
	let s = 0,
		n = -1,
		i = !1;
	return new TransformStream({
		transform(c, r) {
			for (a.push(c); ; ) {
				if (s === 0) {
					if (zn(a) < 1) break;
					const o = Un(a, 1);
					(i = (o[0] & 128) === 128),
						(n = o[0] & 127),
						n < 126 ? (s = 3) : n === 126 ? (s = 1) : (s = 2);
				} else if (s === 1) {
					if (zn(a) < 2) break;
					const o = Un(a, 2);
					(n = new DataView(o.buffer, o.byteOffset, o.length).getUint16(0)),
						(s = 3);
				} else if (s === 2) {
					if (zn(a) < 8) break;
					const o = Un(a, 8),
						u = new DataView(o.buffer, o.byteOffset, o.length),
						h = u.getUint32(0);
					if (h > 2 ** 21 - 1) {
						r.enqueue(xo);
						break;
					}
					(n = h * 2 ** 32 + u.getUint32(4)), (s = 3);
				} else {
					if (zn(a) < n) break;
					const o = Un(a, n);
					r.enqueue(Du(i ? o : dr.decode(o), t)), (s = 0);
				}
				if (n === 0 || n > e) {
					r.enqueue(xo);
					break;
				}
			}
		},
	});
}
const rx = 4;
function Ae(e) {
	if (e) return Rj(e);
}
function Rj(e) {
	for (var t in Ae.prototype) e[t] = Ae.prototype[t];
	return e;
}
Ae.prototype.on = Ae.prototype.addEventListener = function (e, t) {
	return (
		(this._callbacks = this._callbacks || {}),
		(this._callbacks["$" + e] = this._callbacks["$" + e] || []).push(t),
		this
	);
};
Ae.prototype.once = function (e, t) {
	function a() {
		this.off(e, a), t.apply(this, arguments);
	}
	return (a.fn = t), this.on(e, a), this;
};
Ae.prototype.off =
	Ae.prototype.removeListener =
	Ae.prototype.removeAllListeners =
	Ae.prototype.removeEventListener =
		function (e, t) {
			if (((this._callbacks = this._callbacks || {}), arguments.length == 0))
				return (this._callbacks = {}), this;
			var a = this._callbacks["$" + e];
			if (!a) return this;
			if (arguments.length == 1) return delete this._callbacks["$" + e], this;
			for (var s, n = 0; n < a.length; n++)
				if (((s = a[n]), s === t || s.fn === t)) {
					a.splice(n, 1);
					break;
				}
			return a.length === 0 && delete this._callbacks["$" + e], this;
		};
Ae.prototype.emit = function (e) {
	this._callbacks = this._callbacks || {};
	for (
		var t = new Array(arguments.length - 1),
			a = this._callbacks["$" + e],
			s = 1;
		s < arguments.length;
		s++
	)
		t[s - 1] = arguments[s];
	if (a) {
		a = a.slice(0);
		for (var s = 0, n = a.length; s < n; ++s) a[s].apply(this, t);
	}
	return this;
};
Ae.prototype.emitReserved = Ae.prototype.emit;
Ae.prototype.listeners = function (e) {
	return (
		(this._callbacks = this._callbacks || {}), this._callbacks["$" + e] || []
	);
};
Ae.prototype.hasListeners = function (e) {
	return !!this.listeners(e).length;
};
const cc =
		typeof Promise == "function" && typeof Promise.resolve == "function"
			? (t) => Promise.resolve().then(t)
			: (t, a) => a(t, 0),
	bt =
		typeof self < "u"
			? self
			: typeof window < "u"
				? window
				: Function("return this")(),
	Oj = "arraybuffer";
function ox(e, ...t) {
	return t.reduce((a, s) => (Object.hasOwn(e, s) && (a[s] = e[s]), a), {});
}
const Dj = bt.setTimeout,
	Mj = bt.clearTimeout;
function rc(e, t) {
	t.useNativeTimers
		? ((e.setTimeoutFn = Dj.bind(bt)), (e.clearTimeoutFn = Mj.bind(bt)))
		: ((e.setTimeoutFn = bt.setTimeout.bind(bt)),
			(e.clearTimeoutFn = bt.clearTimeout.bind(bt)));
}
const zj = 1.33;
function Uj(e) {
	return typeof e == "string"
		? Lj(e)
		: Math.ceil((e.byteLength || e.size) * zj);
}
function Lj(e) {
	let t = 0,
		a = 0;
	for (let s = 0, n = e.length; s < n; s++)
		(t = e.charCodeAt(s)),
			t < 128
				? (a += 1)
				: t < 2048
					? (a += 2)
					: t < 55296 || t >= 57344
						? (a += 3)
						: (s++, (a += 4));
	return a;
}
function ux() {
	return (
		Date.now().toString(36).substring(3) +
		Math.random().toString(36).substring(2, 5)
	);
}
function kj(e) {
	let t = "";
	for (const a in e)
		Object.hasOwn(e, a) &&
			(t.length && (t += "&"),
			(t += encodeURIComponent(a) + "=" + encodeURIComponent(e[a])));
	return t;
}
function Bj(e) {
	const t = {},
		a = e.split("&");
	for (let s = 0, n = a.length; s < n; s++) {
		const i = a[s].split("=");
		t[decodeURIComponent(i[0])] = decodeURIComponent(i[1]);
	}
	return t;
}
class qj extends Error {
	constructor(t, a, s) {
		super(t),
			(this.description = a),
			(this.context = s),
			(this.type = "TransportError");
	}
}
class Mu extends Ae {
	constructor(t) {
		super(),
			(this.writable = !1),
			rc(this, t),
			(this.opts = t),
			(this.query = t.query),
			(this.socket = t.socket),
			(this.supportsBinary = !t.forceBase64);
	}
	onError(t, a, s) {
		return super.emitReserved("error", new qj(t, a, s)), this;
	}
	open() {
		return (this.readyState = "opening"), this.doOpen(), this;
	}
	close() {
		return (
			(this.readyState === "opening" || this.readyState === "open") &&
				(this.doClose(), this.onClose()),
			this
		);
	}
	send(t) {
		this.readyState === "open" && this.write(t);
	}
	onOpen() {
		(this.readyState = "open"),
			(this.writable = !0),
			super.emitReserved("open");
	}
	onData(t) {
		const a = Du(t, this.socket.binaryType);
		this.onPacket(a);
	}
	onPacket(t) {
		super.emitReserved("packet", t);
	}
	onClose(t) {
		(this.readyState = "closed"), super.emitReserved("close", t);
	}
	pause(t) {}
	createUri(t, a = {}) {
		return (
			t +
			"://" +
			this._hostname() +
			this._port() +
			this.opts.path +
			this._query(a)
		);
	}
	_hostname() {
		const t = this.opts.hostname;
		return t.indexOf(":") === -1 ? t : "[" + t + "]";
	}
	_port() {
		return this.opts.port &&
			((this.opts.secure && Number(this.opts.port) !== 443) ||
				(!this.opts.secure && Number(this.opts.port) !== 80))
			? ":" + this.opts.port
			: "";
	}
	_query(t) {
		const a = kj(t);
		return a.length ? "?" + a : "";
	}
}
class Hj extends Mu {
	constructor() {
		super(...arguments), (this._polling = !1);
	}
	get name() {
		return "polling";
	}
	doOpen() {
		this._poll();
	}
	pause(t) {
		this.readyState = "pausing";
		const a = () => {
			(this.readyState = "paused"), t();
		};
		if (this._polling || !this.writable) {
			let s = 0;
			this._polling &&
				(s++,
				this.once("pollComplete", () => {
					--s || a();
				})),
				this.writable ||
					(s++,
					this.once("drain", () => {
						--s || a();
					}));
		} else a();
	}
	_poll() {
		(this._polling = !0), this.doPoll(), this.emitReserved("poll");
	}
	onData(t) {
		const a = (s) => {
			if (
				(this.readyState === "opening" && s.type === "open" && this.onOpen(),
				s.type === "close")
			)
				return (
					this.onClose({ description: "transport closed by the server" }), !1
				);
			this.onPacket(s);
		};
		Tj(t, this.socket.binaryType).forEach(a),
			this.readyState !== "closed" &&
				((this._polling = !1),
				this.emitReserved("pollComplete"),
				this.readyState === "open" && this._poll());
	}
	doClose() {
		const t = () => {
			this.write([{ type: "close" }]);
		};
		this.readyState === "open" ? t() : this.once("open", t);
	}
	write(t) {
		(this.writable = !1),
			Cj(t, (a) => {
				this.doWrite(a, () => {
					(this.writable = !0), this.emitReserved("drain");
				});
			});
	}
	uri() {
		const t = this.opts.secure ? "https" : "http",
			a = this.query || {};
		return (
			this.opts.timestampRequests !== !1 &&
				(a[this.opts.timestampParam] = ux()),
			!this.supportsBinary && !a.sid && (a.b64 = 1),
			this.createUri(t, a)
		);
	}
}
let dx = !1;
try {
	dx = typeof XMLHttpRequest < "u" && "withCredentials" in new XMLHttpRequest();
} catch {}
const Yj = dx;
function Gj() {}
class Vj extends Hj {
	constructor(t) {
		if ((super(t), typeof location < "u")) {
			const a = location.protocol === "https:";
			let s = location.port;
			s || (s = a ? "443" : "80"),
				(this.xd =
					(typeof location < "u" && t.hostname !== location.hostname) ||
					s !== t.port);
		}
	}
	doWrite(t, a) {
		const s = this.request({ method: "POST", data: t });
		s.on("success", a),
			s.on("error", (n, i) => {
				this.onError("xhr post error", n, i);
			});
	}
	doPoll() {
		const t = this.request();
		t.on("data", this.onData.bind(this)),
			t.on("error", (a, s) => {
				this.onError("xhr poll error", a, s);
			}),
			(this.pollXhr = t);
	}
}
class Bt extends Ae {
	constructor(t, a, s) {
		super(),
			(this.createRequest = t),
			rc(this, s),
			(this._opts = s),
			(this._method = s.method || "GET"),
			(this._uri = a),
			(this._data = s.data !== void 0 ? s.data : null),
			this._create();
	}
	_create() {
		var t;
		const a = ox(
			this._opts,
			"agent",
			"pfx",
			"key",
			"passphrase",
			"cert",
			"ca",
			"ciphers",
			"rejectUnauthorized",
			"autoUnref",
		);
		a.xdomain = !!this._opts.xd;
		const s = (this._xhr = this.createRequest(a));
		try {
			s.open(this._method, this._uri, !0);
			try {
				if (this._opts.extraHeaders) {
					s.setDisableHeaderCheck && s.setDisableHeaderCheck(!0);
					for (const n in this._opts.extraHeaders)
						Object.hasOwn(this._opts.extraHeaders, n) &&
							s.setRequestHeader(n, this._opts.extraHeaders[n]);
				}
			} catch {}
			if (this._method === "POST")
				try {
					s.setRequestHeader("Content-type", "text/plain;charset=UTF-8");
				} catch {}
			try {
				s.setRequestHeader("Accept", "*/*");
			} catch {}
			(t = this._opts.cookieJar) === null || t === void 0 || t.addCookies(s),
				"withCredentials" in s &&
					(s.withCredentials = this._opts.withCredentials),
				this._opts.requestTimeout && (s.timeout = this._opts.requestTimeout),
				(s.onreadystatechange = () => {
					var n;
					s.readyState === 3 &&
						((n = this._opts.cookieJar) === null ||
							n === void 0 ||
							n.parseCookies(s.getResponseHeader("set-cookie"))),
						s.readyState === 4 &&
							(s.status === 200 || s.status === 1223
								? this._onLoad()
								: this.setTimeoutFn(() => {
										this._onError(typeof s.status == "number" ? s.status : 0);
									}, 0));
				}),
				s.send(this._data);
		} catch (n) {
			this.setTimeoutFn(() => {
				this._onError(n);
			}, 0);
			return;
		}
		typeof document < "u" &&
			((this._index = Bt.requestsCount++), (Bt.requests[this._index] = this));
	}
	_onError(t) {
		this.emitReserved("error", t, this._xhr), this._cleanup(!0);
	}
	_cleanup(t) {
		if (!(typeof this._xhr > "u" || this._xhr === null)) {
			if (((this._xhr.onreadystatechange = Gj), t))
				try {
					this._xhr.abort();
				} catch {}
			typeof document < "u" && delete Bt.requests[this._index],
				(this._xhr = null);
		}
	}
	_onLoad() {
		const t = this._xhr.responseText;
		t !== null &&
			(this.emitReserved("data", t),
			this.emitReserved("success"),
			this._cleanup());
	}
	abort() {
		this._cleanup();
	}
}
Bt.requestsCount = 0;
Bt.requests = {};
if (typeof document < "u") {
	if (typeof attachEvent == "function") attachEvent("onunload", wf);
	else if (typeof addEventListener == "function") {
		const e = "onpagehide" in bt ? "pagehide" : "unload";
		addEventListener(e, wf, !1);
	}
}
function wf() {
	for (const e in Bt.requests)
		Object.hasOwn(Bt.requests, e) && Bt.requests[e].abort();
}
const Qj = (() => {
	const e = fx({ xdomain: !1 });
	return e && e.responseType !== null;
})();
class Xj extends Vj {
	constructor(t) {
		super(t);
		const a = t && t.forceBase64;
		this.supportsBinary = Qj && !a;
	}
	request(t = {}) {
		return (
			Object.assign(t, { xd: this.xd }, this.opts), new Bt(fx, this.uri(), t)
		);
	}
}
function fx(e) {
	const t = e.xdomain;
	try {
		if (typeof XMLHttpRequest < "u" && (!t || Yj)) return new XMLHttpRequest();
	} catch {}
	if (!t)
		try {
			return new bt[["Active"].concat("Object").join("X")]("Microsoft.XMLHTTP");
		} catch {}
}
const mx =
	typeof navigator < "u" &&
	typeof navigator.product == "string" &&
	navigator.product.toLowerCase() === "reactnative";
class Zj extends Mu {
	get name() {
		return "websocket";
	}
	doOpen() {
		const t = this.uri(),
			a = this.opts.protocols,
			s = mx
				? {}
				: ox(
						this.opts,
						"agent",
						"perMessageDeflate",
						"pfx",
						"key",
						"passphrase",
						"cert",
						"ca",
						"ciphers",
						"rejectUnauthorized",
						"localAddress",
						"protocolVersion",
						"origin",
						"maxPayload",
						"family",
						"checkServerIdentity",
					);
		this.opts.extraHeaders && (s.headers = this.opts.extraHeaders);
		try {
			this.ws = this.createSocket(t, a, s);
		} catch (n) {
			return this.emitReserved("error", n);
		}
		(this.ws.binaryType = this.socket.binaryType), this.addEventListeners();
	}
	addEventListeners() {
		(this.ws.onopen = () => {
			this.opts.autoUnref && this.ws._socket.unref(), this.onOpen();
		}),
			(this.ws.onclose = (t) =>
				this.onClose({
					description: "websocket connection closed",
					context: t,
				})),
			(this.ws.onmessage = (t) => this.onData(t.data)),
			(this.ws.onerror = (t) => this.onError("websocket error", t));
	}
	write(t) {
		this.writable = !1;
		for (let a = 0; a < t.length; a++) {
			const s = t[a],
				n = a === t.length - 1;
			Ou(s, this.supportsBinary, (i) => {
				try {
					this.doWrite(s, i);
				} catch {}
				n &&
					cc(() => {
						(this.writable = !0), this.emitReserved("drain");
					}, this.setTimeoutFn);
			});
		}
	}
	doClose() {
		typeof this.ws < "u" &&
			((this.ws.onerror = () => {}), this.ws.close(), (this.ws = null));
	}
	uri() {
		const t = this.opts.secure ? "wss" : "ws",
			a = this.query || {};
		return (
			this.opts.timestampRequests && (a[this.opts.timestampParam] = ux()),
			this.supportsBinary || (a.b64 = 1),
			this.createUri(t, a)
		);
	}
}
const fr = bt.WebSocket || bt.MozWebSocket;
class $j extends Zj {
	createSocket(t, a, s) {
		return mx ? new fr(t, a, s) : a ? new fr(t, a) : new fr(t);
	}
	doWrite(t, a) {
		this.ws.send(a);
	}
}
class Kj extends Mu {
	get name() {
		return "webtransport";
	}
	doOpen() {
		try {
			this._transport = new WebTransport(
				this.createUri("https"),
				this.opts.transportOptions[this.name],
			);
		} catch (t) {
			return this.emitReserved("error", t);
		}
		this._transport.closed
			.then(() => {
				this.onClose();
			})
			.catch((t) => {
				this.onError("webtransport error", t);
			}),
			this._transport.ready.then(() => {
				this._transport.createBidirectionalStream().then((t) => {
					const a = Aj(Number.MAX_SAFE_INTEGER, this.socket.binaryType),
						s = t.readable.pipeThrough(a).getReader(),
						n = _j();
					n.readable.pipeTo(t.writable),
						(this._writer = n.writable.getWriter());
					const i = () => {
						s.read()
							.then(({ done: r, value: o }) => {
								r || (this.onPacket(o), i());
							})
							.catch((r) => {});
					};
					i();
					const c = { type: "open" };
					this.query.sid && (c.data = `{"sid":"${this.query.sid}"}`),
						this._writer.write(c).then(() => this.onOpen());
				});
			});
	}
	write(t) {
		this.writable = !1;
		for (let a = 0; a < t.length; a++) {
			const s = t[a],
				n = a === t.length - 1;
			this._writer.write(s).then(() => {
				n &&
					cc(() => {
						(this.writable = !0), this.emitReserved("drain");
					}, this.setTimeoutFn);
			});
		}
	}
	doClose() {
		var t;
		(t = this._transport) === null || t === void 0 || t.close();
	}
}
const Jj = { websocket: $j, webtransport: Kj, polling: Xj },
	Fj =
		/^(?:(?![^:@/?#]+:[^:@/]*@)(http|https|ws|wss):\/\/)?((?:(([^:@/?#]*)(?::([^:@/?#]*))?)?@)?((?:[a-f0-9]{0,4}:){2,7}[a-f0-9]{0,4}|[^:/?#]*)(?::(\d*))?)(((\/(?:[^?#](?![^?#/]*\.[^?#/.]+(?:[?#]|$)))*\/?)?([^?#/]*))(?:\?([^#]*))?(?:#(.*))?)/,
	Wj = [
		"source",
		"protocol",
		"authority",
		"userInfo",
		"user",
		"password",
		"host",
		"port",
		"relative",
		"path",
		"directory",
		"file",
		"query",
		"anchor",
	];
function go(e) {
	if (e.length > 8e3) throw "URI too long";
	const t = e,
		a = e.indexOf("["),
		s = e.indexOf("]");
	a != -1 &&
		s != -1 &&
		(e =
			e.substring(0, a) +
			e.substring(a, s).replace(/:/g, ";") +
			e.substring(s, e.length));
	let n = Fj.exec(e || ""),
		i = {},
		c = 14;
	for (; c--; ) i[Wj[c]] = n[c] || "";
	return (
		a != -1 &&
			s != -1 &&
			((i.source = t),
			(i.host = i.host.substring(1, i.host.length - 1).replace(/;/g, ":")),
			(i.authority = i.authority
				.replace("[", "")
				.replace("]", "")
				.replace(/;/g, ":")),
			(i.ipv6uri = !0)),
		(i.pathNames = Pj(i, i.path)),
		(i.queryKey = Ij(i, i.query)),
		i
	);
}
function Pj(e, t) {
	const a = /\/{2,9}/g,
		s = t.replace(a, "/").split("/");
	return (
		(t.slice(0, 1) == "/" || t.length === 0) && s.splice(0, 1),
		t.slice(-1) == "/" && s.splice(s.length - 1, 1),
		s
	);
}
function Ij(e, t) {
	const a = {};
	return (
		t.replace(/(?:^|&)([^&=]*)=?([^&]*)/g, (s, n, i) => {
			n && (a[n] = i);
		}),
		a
	);
}
const bo =
		typeof addEventListener == "function" &&
		typeof removeEventListener == "function",
	ti = [];
bo &&
	addEventListener(
		"offline",
		() => {
			ti.forEach((e) => e());
		},
		!1,
	);
class za extends Ae {
	constructor(t, a) {
		if (
			(super(),
			(this.binaryType = Oj),
			(this.writeBuffer = []),
			(this._prevBufferLen = 0),
			(this._pingInterval = -1),
			(this._pingTimeout = -1),
			(this._maxPayload = -1),
			(this._pingTimeoutTime = 1 / 0),
			t && typeof t == "object" && ((a = t), (t = null)),
			t)
		) {
			const s = go(t);
			(a.hostname = s.host),
				(a.secure = s.protocol === "https" || s.protocol === "wss"),
				(a.port = s.port),
				s.query && (a.query = s.query);
		} else a.host && (a.hostname = go(a.host).host);
		rc(this, a),
			(this.secure =
				a.secure != null
					? a.secure
					: typeof location < "u" && location.protocol === "https:"),
			a.hostname && !a.port && (a.port = this.secure ? "443" : "80"),
			(this.hostname =
				a.hostname ||
				(typeof location < "u" ? location.hostname : "localhost")),
			(this.port =
				a.port ||
				(typeof location < "u" && location.port
					? location.port
					: this.secure
						? "443"
						: "80")),
			(this.transports = []),
			(this._transportsByName = {}),
			a.transports.forEach((s) => {
				const n = s.prototype.name;
				this.transports.push(n), (this._transportsByName[n] = s);
			}),
			(this.opts = Object.assign(
				{
					path: "/engine.io",
					agent: !1,
					withCredentials: !1,
					upgrade: !0,
					timestampParam: "t",
					rememberUpgrade: !1,
					addTrailingSlash: !0,
					rejectUnauthorized: !0,
					perMessageDeflate: { threshold: 1024 },
					transportOptions: {},
					closeOnBeforeunload: !1,
				},
				a,
			)),
			(this.opts.path =
				this.opts.path.replace(/\/$/, "") +
				(this.opts.addTrailingSlash ? "/" : "")),
			typeof this.opts.query == "string" &&
				(this.opts.query = Bj(this.opts.query)),
			bo &&
				(this.opts.closeOnBeforeunload &&
					((this._beforeunloadEventListener = () => {
						this.transport &&
							(this.transport.removeAllListeners(), this.transport.close());
					}),
					addEventListener(
						"beforeunload",
						this._beforeunloadEventListener,
						!1,
					)),
				this.hostname !== "localhost" &&
					((this._offlineEventListener = () => {
						this._onClose("transport close", {
							description: "network connection lost",
						});
					}),
					ti.push(this._offlineEventListener))),
			this.opts.withCredentials && (this._cookieJar = void 0),
			this._open();
	}
	createTransport(t) {
		const a = Object.assign({}, this.opts.query);
		(a.EIO = rx), (a.transport = t), this.id && (a.sid = this.id);
		const s = Object.assign(
			{},
			this.opts,
			{
				query: a,
				socket: this,
				hostname: this.hostname,
				secure: this.secure,
				port: this.port,
			},
			this.opts.transportOptions[t],
		);
		return new this._transportsByName[t](s);
	}
	_open() {
		if (this.transports.length === 0) {
			this.setTimeoutFn(() => {
				this.emitReserved("error", "No transports available");
			}, 0);
			return;
		}
		const t =
			this.opts.rememberUpgrade &&
			za.priorWebsocketSuccess &&
			this.transports.indexOf("websocket") !== -1
				? "websocket"
				: this.transports[0];
		this.readyState = "opening";
		const a = this.createTransport(t);
		a.open(), this.setTransport(a);
	}
	setTransport(t) {
		this.transport && this.transport.removeAllListeners(),
			(this.transport = t),
			t
				.on("drain", this._onDrain.bind(this))
				.on("packet", this._onPacket.bind(this))
				.on("error", this._onError.bind(this))
				.on("close", (a) => this._onClose("transport close", a));
	}
	onOpen() {
		(this.readyState = "open"),
			(za.priorWebsocketSuccess = this.transport.name === "websocket"),
			this.emitReserved("open"),
			this.flush();
	}
	_onPacket(t) {
		if (
			this.readyState === "opening" ||
			this.readyState === "open" ||
			this.readyState === "closing"
		)
			switch (
				(this.emitReserved("packet", t), this.emitReserved("heartbeat"), t.type)
			) {
				case "open":
					this.onHandshake(JSON.parse(t.data));
					break;
				case "ping":
					this._sendPacket("pong"),
						this.emitReserved("ping"),
						this.emitReserved("pong"),
						this._resetPingTimeout();
					break;
				case "error": {
					const a = new Error("server error");
					(a.code = t.data), this._onError(a);
					break;
				}
				case "message":
					this.emitReserved("data", t.data),
						this.emitReserved("message", t.data);
					break;
			}
	}
	onHandshake(t) {
		this.emitReserved("handshake", t),
			(this.id = t.sid),
			(this.transport.query.sid = t.sid),
			(this._pingInterval = t.pingInterval),
			(this._pingTimeout = t.pingTimeout),
			(this._maxPayload = t.maxPayload),
			this.onOpen(),
			this.readyState !== "closed" && this._resetPingTimeout();
	}
	_resetPingTimeout() {
		this.clearTimeoutFn(this._pingTimeoutTimer);
		const t = this._pingInterval + this._pingTimeout;
		(this._pingTimeoutTime = Date.now() + t),
			(this._pingTimeoutTimer = this.setTimeoutFn(() => {
				this._onClose("ping timeout");
			}, t)),
			this.opts.autoUnref && this._pingTimeoutTimer.unref();
	}
	_onDrain() {
		this.writeBuffer.splice(0, this._prevBufferLen),
			(this._prevBufferLen = 0),
			this.writeBuffer.length === 0 ? this.emitReserved("drain") : this.flush();
	}
	flush() {
		if (
			this.readyState !== "closed" &&
			this.transport.writable &&
			!this.upgrading &&
			this.writeBuffer.length
		) {
			const t = this._getWritablePackets();
			this.transport.send(t),
				(this._prevBufferLen = t.length),
				this.emitReserved("flush");
		}
	}
	_getWritablePackets() {
		if (
			!(
				this._maxPayload &&
				this.transport.name === "polling" &&
				this.writeBuffer.length > 1
			)
		)
			return this.writeBuffer;
		let a = 1;
		for (let s = 0; s < this.writeBuffer.length; s++) {
			const n = this.writeBuffer[s].data;
			if ((n && (a += Uj(n)), s > 0 && a > this._maxPayload))
				return this.writeBuffer.slice(0, s);
			a += 2;
		}
		return this.writeBuffer;
	}
	_hasPingExpired() {
		if (!this._pingTimeoutTime) return !0;
		const t = Date.now() > this._pingTimeoutTime;
		return (
			t &&
				((this._pingTimeoutTime = 0),
				cc(() => {
					this._onClose("ping timeout");
				}, this.setTimeoutFn)),
			t
		);
	}
	write(t, a, s) {
		return this._sendPacket("message", t, a, s), this;
	}
	send(t, a, s) {
		return this._sendPacket("message", t, a, s), this;
	}
	_sendPacket(t, a, s, n) {
		if (
			(typeof a == "function" && ((n = a), (a = void 0)),
			typeof s == "function" && ((n = s), (s = null)),
			this.readyState === "closing" || this.readyState === "closed")
		)
			return;
		(s = s || {}), (s.compress = s.compress !== !1);
		const i = { type: t, data: a, options: s };
		this.emitReserved("packetCreate", i),
			this.writeBuffer.push(i),
			n && this.once("flush", n),
			this.flush();
	}
	close() {
		const t = () => {
				this._onClose("forced close"), this.transport.close();
			},
			a = () => {
				this.off("upgrade", a), this.off("upgradeError", a), t();
			},
			s = () => {
				this.once("upgrade", a), this.once("upgradeError", a);
			};
		return (
			(this.readyState === "opening" || this.readyState === "open") &&
				((this.readyState = "closing"),
				this.writeBuffer.length
					? this.once("drain", () => {
							this.upgrading ? s() : t();
						})
					: this.upgrading
						? s()
						: t()),
			this
		);
	}
	_onError(t) {
		if (
			((za.priorWebsocketSuccess = !1),
			this.opts.tryAllTransports &&
				this.transports.length > 1 &&
				this.readyState === "opening")
		)
			return this.transports.shift(), this._open();
		this.emitReserved("error", t), this._onClose("transport error", t);
	}
	_onClose(t, a) {
		if (
			this.readyState === "opening" ||
			this.readyState === "open" ||
			this.readyState === "closing"
		) {
			if (
				(this.clearTimeoutFn(this._pingTimeoutTimer),
				this.transport.removeAllListeners("close"),
				this.transport.close(),
				this.transport.removeAllListeners(),
				bo &&
					(this._beforeunloadEventListener &&
						removeEventListener(
							"beforeunload",
							this._beforeunloadEventListener,
							!1,
						),
					this._offlineEventListener))
			) {
				const s = ti.indexOf(this._offlineEventListener);
				s !== -1 && ti.splice(s, 1);
			}
			(this.readyState = "closed"),
				(this.id = null),
				this.emitReserved("close", t, a),
				(this.writeBuffer = []),
				(this._prevBufferLen = 0);
		}
	}
}
za.protocol = rx;
class e0 extends za {
	constructor() {
		super(...arguments), (this._upgrades = []);
	}
	onOpen() {
		if ((super.onOpen(), this.readyState === "open" && this.opts.upgrade))
			for (let t = 0; t < this._upgrades.length; t++)
				this._probe(this._upgrades[t]);
	}
	_probe(t) {
		let a = this.createTransport(t),
			s = !1;
		za.priorWebsocketSuccess = !1;
		const n = () => {
			s ||
				(a.send([{ type: "ping", data: "probe" }]),
				a.once("packet", (m) => {
					if (!s)
						if (m.type === "pong" && m.data === "probe") {
							if (
								((this.upgrading = !0), this.emitReserved("upgrading", a), !a)
							)
								return;
							(za.priorWebsocketSuccess = a.name === "websocket"),
								this.transport.pause(() => {
									s ||
										(this.readyState !== "closed" &&
											(h(),
											this.setTransport(a),
											a.send([{ type: "upgrade" }]),
											this.emitReserved("upgrade", a),
											(a = null),
											(this.upgrading = !1),
											this.flush()));
								});
						} else {
							const x = new Error("probe error");
							(x.transport = a.name), this.emitReserved("upgradeError", x);
						}
				}));
		};
		function i() {
			s || ((s = !0), h(), a.close(), (a = null));
		}
		const c = (m) => {
			const x = new Error("probe error: " + m);
			(x.transport = a.name), i(), this.emitReserved("upgradeError", x);
		};
		function r() {
			c("transport closed");
		}
		function o() {
			c("socket closed");
		}
		function u(m) {
			a && m.name !== a.name && i();
		}
		const h = () => {
			a.removeListener("open", n),
				a.removeListener("error", c),
				a.removeListener("close", r),
				this.off("close", o),
				this.off("upgrading", u);
		};
		a.once("open", n),
			a.once("error", c),
			a.once("close", r),
			this.once("close", o),
			this.once("upgrading", u),
			this._upgrades.indexOf("webtransport") !== -1 && t !== "webtransport"
				? this.setTimeoutFn(() => {
						s || a.open();
					}, 200)
				: a.open();
	}
	onHandshake(t) {
		(this._upgrades = this._filterUpgrades(t.upgrades)), super.onHandshake(t);
	}
	_filterUpgrades(t) {
		const a = [];
		for (let s = 0; s < t.length; s++)
			~this.transports.indexOf(t[s]) && a.push(t[s]);
		return a;
	}
}
const t0 = class extends e0 {
	constructor(t, a = {}) {
		const s = typeof t == "object",
			n = s ? { ...t } : { ...a };
		(!n.transports || (n.transports && typeof n.transports[0] == "string")) &&
			(n.transports = (n.transports || ["polling", "websocket", "webtransport"])
				.map((i) => Jj[i])
				.filter((i) => !!i)),
			super(s ? n : t, n);
	}
};
function a0(e, t = "", a) {
	let s = e;
	(a = a || (typeof location < "u" && location)),
		e == null && (e = a.protocol + "//" + a.host),
		typeof e == "string" &&
			(e.charAt(0) === "/" &&
				(e.charAt(1) === "/" ? (e = a.protocol + e) : (e = a.host + e)),
			/^(https?|wss?):\/\//.test(e) ||
				(typeof a < "u" ? (e = a.protocol + "//" + e) : (e = "https://" + e)),
			(s = go(e))),
		s.port ||
			(/^(http|ws)$/.test(s.protocol)
				? (s.port = "80")
				: /^(http|ws)s$/.test(s.protocol) && (s.port = "443")),
		(s.path = s.path || "/");
	const i = s.host.indexOf(":") !== -1 ? "[" + s.host + "]" : s.host;
	return (
		(s.id = s.protocol + "://" + i + ":" + s.port + t),
		(s.href =
			s.protocol + "://" + i + (a && a.port === s.port ? "" : ":" + s.port)),
		s
	);
}
const s0 = typeof ArrayBuffer == "function",
	l0 = (e) =>
		typeof ArrayBuffer.isView == "function"
			? ArrayBuffer.isView(e)
			: e.buffer instanceof ArrayBuffer,
	hx = Object.prototype.toString,
	n0 =
		typeof Blob == "function" ||
		(typeof Blob < "u" && hx.call(Blob) === "[object BlobConstructor]"),
	i0 =
		typeof File == "function" ||
		(typeof File < "u" && hx.call(File) === "[object FileConstructor]");
function zu(e) {
	return (
		(s0 && (e instanceof ArrayBuffer || l0(e))) ||
		(n0 && e instanceof Blob) ||
		(i0 && e instanceof File)
	);
}
function ai(e, t) {
	if (!e || typeof e != "object") return !1;
	if (Array.isArray(e)) {
		for (let a = 0, s = e.length; a < s; a++) if (ai(e[a])) return !0;
		return !1;
	}
	if (zu(e)) return !0;
	if (e.toJSON && typeof e.toJSON == "function" && arguments.length === 1)
		return ai(e.toJSON(), !0);
	for (const a in e) if (Object.hasOwn(e, a) && ai(e[a])) return !0;
	return !1;
}
function c0(e) {
	const t = [],
		a = e.data,
		s = e;
	return (
		(s.data = yo(a, t)), (s.attachments = t.length), { packet: s, buffers: t }
	);
}
function yo(e, t) {
	if (!e) return e;
	if (zu(e)) {
		const a = { _placeholder: !0, num: t.length };
		return t.push(e), a;
	} else if (Array.isArray(e)) {
		const a = new Array(e.length);
		for (let s = 0; s < e.length; s++) a[s] = yo(e[s], t);
		return a;
	} else if (typeof e == "object" && !(e instanceof Date)) {
		const a = {};
		for (const s in e) Object.hasOwn(e, s) && (a[s] = yo(e[s], t));
		return a;
	}
	return e;
}
function r0(e, t) {
	return (e.data = vo(e.data, t)), delete e.attachments, e;
}
function vo(e, t) {
	if (!e) return e;
	if (e && e._placeholder === !0) {
		if (typeof e.num == "number" && e.num >= 0 && e.num < t.length)
			return t[e.num];
		throw new Error("illegal attachments");
	} else if (Array.isArray(e))
		for (let a = 0; a < e.length; a++) e[a] = vo(e[a], t);
	else if (typeof e == "object")
		for (const a in e) Object.hasOwn(e, a) && (e[a] = vo(e[a], t));
	return e;
}
const o0 = [
	"connect",
	"connect_error",
	"disconnect",
	"disconnecting",
	"newListener",
	"removeListener",
];
var P;
((e) => {
	(e[(e.CONNECT = 0)] = "CONNECT"),
		(e[(e.DISCONNECT = 1)] = "DISCONNECT"),
		(e[(e.EVENT = 2)] = "EVENT"),
		(e[(e.ACK = 3)] = "ACK"),
		(e[(e.CONNECT_ERROR = 4)] = "CONNECT_ERROR"),
		(e[(e.BINARY_EVENT = 5)] = "BINARY_EVENT"),
		(e[(e.BINARY_ACK = 6)] = "BINARY_ACK");
})(P || (P = {}));
class u0 {
	constructor(t) {
		this.replacer = t;
	}
	encode(t) {
		return (t.type === P.EVENT || t.type === P.ACK) && ai(t)
			? this.encodeAsBinary({
					type: t.type === P.EVENT ? P.BINARY_EVENT : P.BINARY_ACK,
					nsp: t.nsp,
					data: t.data,
					id: t.id,
				})
			: [this.encodeAsString(t)];
	}
	encodeAsString(t) {
		let a = "" + t.type;
		return (
			(t.type === P.BINARY_EVENT || t.type === P.BINARY_ACK) &&
				(a += t.attachments + "-"),
			t.nsp && t.nsp !== "/" && (a += t.nsp + ","),
			t.id != null && (a += t.id),
			t.data != null && (a += JSON.stringify(t.data, this.replacer)),
			a
		);
	}
	encodeAsBinary(t) {
		const a = c0(t),
			s = this.encodeAsString(a.packet),
			n = a.buffers;
		return n.unshift(s), n;
	}
}
class Uu extends Ae {
	constructor(t) {
		super(),
			(this.opts = Object.assign(
				{ reviver: void 0, maxAttachments: 10 },
				typeof t == "function" ? { reviver: t } : t,
			));
	}
	add(t) {
		let a;
		if (typeof t == "string") {
			if (this.reconstructor)
				throw new Error("got plaintext data when reconstructing a packet");
			a = this.decodeString(t);
			const s = a.type === P.BINARY_EVENT;
			s || a.type === P.BINARY_ACK
				? ((a.type = s ? P.EVENT : P.ACK),
					(this.reconstructor = new d0(a)),
					a.attachments === 0 && super.emitReserved("decoded", a))
				: super.emitReserved("decoded", a);
		} else if (zu(t) || t.base64)
			if (this.reconstructor)
				(a = this.reconstructor.takeBinaryData(t)),
					a && ((this.reconstructor = null), super.emitReserved("decoded", a));
			else throw new Error("got binary data when not reconstructing a packet");
		else throw new Error("Unknown type: " + t);
	}
	decodeString(t) {
		let a = 0;
		const s = { type: Number(t.charAt(0)) };
		if (P[s.type] === void 0) throw new Error("unknown packet type " + s.type);
		if (s.type === P.BINARY_EVENT || s.type === P.BINARY_ACK) {
			const i = a + 1;
			for (; t.charAt(++a) !== "-" && a != t.length; );
			const c = t.substring(i, a);
			if (c != Number(c) || t.charAt(a) !== "-")
				throw new Error("Illegal attachments");
			const r = Number(c);
			if (!f0(r) || r < 0) throw new Error("Illegal attachments");
			if (r > this.opts.maxAttachments) throw new Error("too many attachments");
			s.attachments = r;
		}
		if (t.charAt(a + 1) === "/") {
			const i = a + 1;
			for (; ++a && !(t.charAt(a) === "," || a === t.length); );
			s.nsp = t.substring(i, a);
		} else s.nsp = "/";
		const n = t.charAt(a + 1);
		if (n !== "" && Number(n) == n) {
			const i = a + 1;
			for (; ++a; ) {
				const c = t.charAt(a);
				if (c == null || Number(c) != c) {
					--a;
					break;
				}
				if (a === t.length) break;
			}
			s.id = Number(t.substring(i, a + 1));
		}
		if (t.charAt(++a)) {
			const i = this.tryParse(t.substr(a));
			if (Uu.isPayloadValid(s.type, i)) s.data = i;
			else throw new Error("invalid payload");
		}
		return s;
	}
	tryParse(t) {
		try {
			return JSON.parse(t, this.opts.reviver);
		} catch {
			return !1;
		}
	}
	static isPayloadValid(t, a) {
		switch (t) {
			case P.CONNECT:
				return Ef(a);
			case P.DISCONNECT:
				return a === void 0;
			case P.CONNECT_ERROR:
				return typeof a == "string" || Ef(a);
			case P.EVENT:
			case P.BINARY_EVENT:
				return (
					Array.isArray(a) &&
					(typeof a[0] == "number" ||
						(typeof a[0] == "string" && o0.indexOf(a[0]) === -1))
				);
			case P.ACK:
			case P.BINARY_ACK:
				return Array.isArray(a);
		}
	}
	destroy() {
		this.reconstructor &&
			(this.reconstructor.finishedReconstruction(),
			(this.reconstructor = null));
	}
}
class d0 {
	constructor(t) {
		(this.packet = t), (this.buffers = []), (this.reconPack = t);
	}
	takeBinaryData(t) {
		if (
			(this.buffers.push(t), this.buffers.length === this.reconPack.attachments)
		) {
			const a = r0(this.reconPack, this.buffers);
			return this.finishedReconstruction(), a;
		}
		return null;
	}
	finishedReconstruction() {
		(this.reconPack = null), (this.buffers = []);
	}
}
const f0 =
	Number.isInteger ||
	((e) => typeof e == "number" && isFinite(e) && Math.floor(e) === e);
function Ef(e) {
	return Object.prototype.toString.call(e) === "[object Object]";
}
const m0 = Object.freeze(
	Object.defineProperty(
		{
			__proto__: null,
			Decoder: Uu,
			Encoder: u0,
			get PacketType() {
				return P;
			},
		},
		Symbol.toStringTag,
		{ value: "Module" },
	),
);
function _t(e, t, a) {
	return (
		e.on(t, a),
		() => {
			e.off(t, a);
		}
	);
}
const h0 = Object.freeze({
	connect: 1,
	connect_error: 1,
	disconnect: 1,
	disconnecting: 1,
	newListener: 1,
	removeListener: 1,
});
class px extends Ae {
	constructor(t, a, s) {
		super(),
			(this.connected = !1),
			(this.recovered = !1),
			(this.receiveBuffer = []),
			(this.sendBuffer = []),
			(this._queue = []),
			(this._queueSeq = 0),
			(this.ids = 0),
			(this.acks = {}),
			(this.flags = {}),
			(this.io = t),
			(this.nsp = a),
			s && s.auth && (this.auth = s.auth),
			(this._opts = Object.assign({}, s)),
			this.io._autoConnect && this.open();
	}
	get disconnected() {
		return !this.connected;
	}
	subEvents() {
		if (this.subs) return;
		const t = this.io;
		this.subs = [
			_t(t, "open", this.onopen.bind(this)),
			_t(t, "packet", this.onpacket.bind(this)),
			_t(t, "error", this.onerror.bind(this)),
			_t(t, "close", this.onclose.bind(this)),
		];
	}
	get active() {
		return !!this.subs;
	}
	connect() {
		return this.connected
			? this
			: (this.subEvents(),
				this.io._reconnecting || this.io.open(),
				this.io._readyState === "open" && this.onopen(),
				this);
	}
	open() {
		return this.connect();
	}
	send(...t) {
		return t.unshift("message"), this.emit.apply(this, t), this;
	}
	emit(t, ...a) {
		var s, n, i;
		if (Object.hasOwn(h0, t))
			throw new Error('"' + t.toString() + '" is a reserved event name');
		if (
			(a.unshift(t),
			this._opts.retries && !this.flags.fromQueue && !this.flags.volatile)
		)
			return this._addToQueue(a), this;
		const c = { type: P.EVENT, data: a };
		if (
			((c.options = {}),
			(c.options.compress = this.flags.compress !== !1),
			typeof a[a.length - 1] == "function")
		) {
			const h = this.ids++,
				m = a.pop();
			this._registerAckCallback(h, m), (c.id = h);
		}
		const r =
				(n =
					(s = this.io.engine) === null || s === void 0
						? void 0
						: s.transport) === null || n === void 0
					? void 0
					: n.writable,
			o =
				this.connected &&
				!(
					!((i = this.io.engine) === null || i === void 0) &&
					i._hasPingExpired()
				);
		return (
			(this.flags.volatile && !r) ||
				(o
					? (this.notifyOutgoingListeners(c), this.packet(c))
					: this.sendBuffer.push(c)),
			(this.flags = {}),
			this
		);
	}
	_registerAckCallback(t, a) {
		var s;
		const n =
			(s = this.flags.timeout) !== null && s !== void 0
				? s
				: this._opts.ackTimeout;
		if (n === void 0) {
			this.acks[t] = a;
			return;
		}
		const i = this.io.setTimeoutFn(() => {
				delete this.acks[t];
				for (let r = 0; r < this.sendBuffer.length; r++)
					this.sendBuffer[r].id === t && this.sendBuffer.splice(r, 1);
				a.call(this, new Error("operation has timed out"));
			}, n),
			c = (...r) => {
				this.io.clearTimeoutFn(i), a.apply(this, r);
			};
		(c.withError = !0), (this.acks[t] = c);
	}
	emitWithAck(t, ...a) {
		return new Promise((s, n) => {
			const i = (c, r) => (c ? n(c) : s(r));
			(i.withError = !0), a.push(i), this.emit(t, ...a);
		});
	}
	_addToQueue(t) {
		let a;
		typeof t[t.length - 1] == "function" && (a = t.pop());
		const s = {
			id: this._queueSeq++,
			tryCount: 0,
			pending: !1,
			args: t,
			flags: Object.assign({ fromQueue: !0 }, this.flags),
		};
		t.push(
			(n, ...i) => (
				this._queue[0],
				n !== null
					? s.tryCount > this._opts.retries && (this._queue.shift(), a && a(n))
					: (this._queue.shift(), a && a(null, ...i)),
				(s.pending = !1),
				this._drainQueue()
			),
		),
			this._queue.push(s),
			this._drainQueue();
	}
	_drainQueue(t = !1) {
		if (!this.connected || this._queue.length === 0) return;
		const a = this._queue[0];
		(a.pending && !t) ||
			((a.pending = !0),
			a.tryCount++,
			(this.flags = a.flags),
			this.emit.apply(this, a.args));
	}
	packet(t) {
		(t.nsp = this.nsp), this.io._packet(t);
	}
	onopen() {
		typeof this.auth == "function"
			? this.auth((t) => {
					this._sendConnectPacket(t);
				})
			: this._sendConnectPacket(this.auth);
	}
	_sendConnectPacket(t) {
		this.packet({
			type: P.CONNECT,
			data: this._pid
				? Object.assign({ pid: this._pid, offset: this._lastOffset }, t)
				: t,
		});
	}
	onerror(t) {
		this.connected || this.emitReserved("connect_error", t);
	}
	onclose(t, a) {
		(this.connected = !1),
			delete this.id,
			this.emitReserved("disconnect", t, a),
			this._clearAcks();
	}
	_clearAcks() {
		Object.keys(this.acks).forEach((t) => {
			if (!this.sendBuffer.some((s) => String(s.id) === t)) {
				const s = this.acks[t];
				delete this.acks[t],
					s.withError &&
						s.call(this, new Error("socket has been disconnected"));
			}
		});
	}
	onpacket(t) {
		if (t.nsp === this.nsp)
			switch (t.type) {
				case P.CONNECT:
					t.data && t.data.sid
						? this.onconnect(t.data.sid, t.data.pid)
						: this.emitReserved(
								"connect_error",
								new Error(
									"It seems you are trying to reach a Socket.IO server in v2.x with a v3.x client, but they are not compatible (more information here: https://socket.io/docs/v3/migrating-from-2-x-to-3-0/)",
								),
							);
					break;
				case P.EVENT:
				case P.BINARY_EVENT:
					this.onevent(t);
					break;
				case P.ACK:
				case P.BINARY_ACK:
					this.onack(t);
					break;
				case P.DISCONNECT:
					this.ondisconnect();
					break;
				case P.CONNECT_ERROR: {
					this.destroy();
					const s = new Error(t.data.message);
					(s.data = t.data.data), this.emitReserved("connect_error", s);
					break;
				}
			}
	}
	onevent(t) {
		const a = t.data || [];
		t.id != null && a.push(this.ack(t.id)),
			this.connected
				? this.emitEvent(a)
				: this.receiveBuffer.push(Object.freeze(a));
	}
	emitEvent(t) {
		if (this._anyListeners && this._anyListeners.length) {
			const a = this._anyListeners.slice();
			for (const s of a) s.apply(this, t);
		}
		super.emit.apply(this, t),
			this._pid &&
				t.length &&
				typeof t[t.length - 1] == "string" &&
				(this._lastOffset = t[t.length - 1]);
	}
	ack(t) {
		let s = !1;
		return (...n) => {
			s || ((s = !0), this.packet({ type: P.ACK, id: t, data: n }));
		};
	}
	onack(t) {
		const a = this.acks[t.id];
		typeof a == "function" &&
			(delete this.acks[t.id],
			a.withError && t.data.unshift(null),
			a.apply(this, t.data));
	}
	onconnect(t, a) {
		(this.id = t),
			(this.recovered = a && this._pid === a),
			(this._pid = a),
			(this.connected = !0),
			this.emitBuffered(),
			this._drainQueue(!0),
			this.emitReserved("connect");
	}
	emitBuffered() {
		this.receiveBuffer.forEach((t) => this.emitEvent(t)),
			(this.receiveBuffer = []),
			this.sendBuffer.forEach((t) => {
				this.notifyOutgoingListeners(t), this.packet(t);
			}),
			(this.sendBuffer = []);
	}
	ondisconnect() {
		this.destroy(), this.onclose("io server disconnect");
	}
	destroy() {
		this.subs && (this.subs.forEach((t) => t()), (this.subs = void 0)),
			this.io._destroy(this);
	}
	disconnect() {
		return (
			this.connected && this.packet({ type: P.DISCONNECT }),
			this.destroy(),
			this.connected && this.onclose("io client disconnect"),
			this
		);
	}
	close() {
		return this.disconnect();
	}
	compress(t) {
		return (this.flags.compress = t), this;
	}
	get volatile() {
		return (this.flags.volatile = !0), this;
	}
	timeout(t) {
		return (this.flags.timeout = t), this;
	}
	onAny(t) {
		return (
			(this._anyListeners = this._anyListeners || []),
			this._anyListeners.push(t),
			this
		);
	}
	prependAny(t) {
		return (
			(this._anyListeners = this._anyListeners || []),
			this._anyListeners.unshift(t),
			this
		);
	}
	offAny(t) {
		if (!this._anyListeners) return this;
		if (t) {
			const a = this._anyListeners;
			for (let s = 0; s < a.length; s++)
				if (t === a[s]) return a.splice(s, 1), this;
		} else this._anyListeners = [];
		return this;
	}
	listenersAny() {
		return this._anyListeners || [];
	}
	onAnyOutgoing(t) {
		return (
			(this._anyOutgoingListeners = this._anyOutgoingListeners || []),
			this._anyOutgoingListeners.push(t),
			this
		);
	}
	prependAnyOutgoing(t) {
		return (
			(this._anyOutgoingListeners = this._anyOutgoingListeners || []),
			this._anyOutgoingListeners.unshift(t),
			this
		);
	}
	offAnyOutgoing(t) {
		if (!this._anyOutgoingListeners) return this;
		if (t) {
			const a = this._anyOutgoingListeners;
			for (let s = 0; s < a.length; s++)
				if (t === a[s]) return a.splice(s, 1), this;
		} else this._anyOutgoingListeners = [];
		return this;
	}
	listenersAnyOutgoing() {
		return this._anyOutgoingListeners || [];
	}
	notifyOutgoingListeners(t) {
		if (this._anyOutgoingListeners && this._anyOutgoingListeners.length) {
			const a = this._anyOutgoingListeners.slice();
			for (const s of a) s.apply(this, t.data);
		}
	}
}
function sl(e) {
	(e = e || {}),
		(this.ms = e.min || 100),
		(this.max = e.max || 1e4),
		(this.factor = e.factor || 2),
		(this.jitter = e.jitter > 0 && e.jitter <= 1 ? e.jitter : 0),
		(this.attempts = 0);
}
sl.prototype.duration = function () {
	var e = this.ms * this.factor ** this.attempts++;
	if (this.jitter) {
		var t = Math.random(),
			a = Math.floor(t * this.jitter * e);
		e = Math.floor(t * 10) & 1 ? e + a : e - a;
	}
	return Math.min(e, this.max) | 0;
};
sl.prototype.reset = function () {
	this.attempts = 0;
};
sl.prototype.setMin = function (e) {
	this.ms = e;
};
sl.prototype.setMax = function (e) {
	this.max = e;
};
sl.prototype.setJitter = function (e) {
	this.jitter = e;
};
class jo extends Ae {
	constructor(t, a) {
		var s;
		super(),
			(this.nsps = {}),
			(this.subs = []),
			t && typeof t == "object" && ((a = t), (t = void 0)),
			(a = a || {}),
			(a.path = a.path || "/socket.io"),
			(this.opts = a),
			rc(this, a),
			this.reconnection(a.reconnection !== !1),
			this.reconnectionAttempts(a.reconnectionAttempts || 1 / 0),
			this.reconnectionDelay(a.reconnectionDelay || 1e3),
			this.reconnectionDelayMax(a.reconnectionDelayMax || 5e3),
			this.randomizationFactor(
				(s = a.randomizationFactor) !== null && s !== void 0 ? s : 0.5,
			),
			(this.backoff = new sl({
				min: this.reconnectionDelay(),
				max: this.reconnectionDelayMax(),
				jitter: this.randomizationFactor(),
			})),
			this.timeout(a.timeout == null ? 2e4 : a.timeout),
			(this._readyState = "closed"),
			(this.uri = t);
		const n = a.parser || m0;
		(this.encoder = new n.Encoder()),
			(this.decoder = new n.Decoder()),
			(this._autoConnect = a.autoConnect !== !1),
			this._autoConnect && this.open();
	}
	reconnection(t) {
		return arguments.length
			? ((this._reconnection = !!t), t || (this.skipReconnect = !0), this)
			: this._reconnection;
	}
	reconnectionAttempts(t) {
		return t === void 0
			? this._reconnectionAttempts
			: ((this._reconnectionAttempts = t), this);
	}
	reconnectionDelay(t) {
		var a;
		return t === void 0
			? this._reconnectionDelay
			: ((this._reconnectionDelay = t),
				(a = this.backoff) === null || a === void 0 || a.setMin(t),
				this);
	}
	randomizationFactor(t) {
		var a;
		return t === void 0
			? this._randomizationFactor
			: ((this._randomizationFactor = t),
				(a = this.backoff) === null || a === void 0 || a.setJitter(t),
				this);
	}
	reconnectionDelayMax(t) {
		var a;
		return t === void 0
			? this._reconnectionDelayMax
			: ((this._reconnectionDelayMax = t),
				(a = this.backoff) === null || a === void 0 || a.setMax(t),
				this);
	}
	timeout(t) {
		return arguments.length ? ((this._timeout = t), this) : this._timeout;
	}
	maybeReconnectOnOpen() {
		!this._reconnecting &&
			this._reconnection &&
			this.backoff.attempts === 0 &&
			this.reconnect();
	}
	open(t) {
		if (~this._readyState.indexOf("open")) return this;
		this.engine = new t0(this.uri, this.opts);
		const a = this.engine;
		(this._readyState = "opening"), (this.skipReconnect = !1);
		const n = _t(a, "open", () => {
				this.onopen(), t && t();
			}),
			i = (r) => {
				this.cleanup(),
					(this._readyState = "closed"),
					this.emitReserved("error", r),
					t ? t(r) : this.maybeReconnectOnOpen();
			},
			c = _t(a, "error", i);
		if (this._timeout !== !1) {
			const r = this._timeout,
				o = this.setTimeoutFn(() => {
					n(), i(new Error("timeout")), a.close();
				}, r);
			this.opts.autoUnref && o.unref(),
				this.subs.push(() => {
					this.clearTimeoutFn(o);
				});
		}
		return this.subs.push(n), this.subs.push(c), this;
	}
	connect(t) {
		return this.open(t);
	}
	onopen() {
		this.cleanup(), (this._readyState = "open"), this.emitReserved("open");
		const t = this.engine;
		this.subs.push(
			_t(t, "ping", this.onping.bind(this)),
			_t(t, "data", this.ondata.bind(this)),
			_t(t, "error", this.onerror.bind(this)),
			_t(t, "close", this.onclose.bind(this)),
			_t(this.decoder, "decoded", this.ondecoded.bind(this)),
		);
	}
	onping() {
		this.emitReserved("ping");
	}
	ondata(t) {
		try {
			this.decoder.add(t);
		} catch (a) {
			this.onclose("parse error", a);
		}
	}
	ondecoded(t) {
		cc(() => {
			this.emitReserved("packet", t);
		}, this.setTimeoutFn);
	}
	onerror(t) {
		this.emitReserved("error", t);
	}
	socket(t, a) {
		let s = this.nsps[t];
		return (
			s
				? this._autoConnect && !s.active && s.connect()
				: ((s = new px(this, t, a)), (this.nsps[t] = s)),
			s
		);
	}
	_destroy(t) {
		const a = Object.keys(this.nsps);
		for (const s of a) if (this.nsps[s].active) return;
		this._close();
	}
	_packet(t) {
		const a = this.encoder.encode(t);
		for (let s = 0; s < a.length; s++) this.engine.write(a[s], t.options);
	}
	cleanup() {
		this.subs.forEach((t) => t()),
			(this.subs.length = 0),
			this.decoder.destroy();
	}
	_close() {
		(this.skipReconnect = !0),
			(this._reconnecting = !1),
			this.onclose("forced close");
	}
	disconnect() {
		return this._close();
	}
	onclose(t, a) {
		var s;
		this.cleanup(),
			(s = this.engine) === null || s === void 0 || s.close(),
			this.backoff.reset(),
			(this._readyState = "closed"),
			this.emitReserved("close", t, a),
			this._reconnection && !this.skipReconnect && this.reconnect();
	}
	reconnect() {
		if (this._reconnecting || this.skipReconnect) return this;
		if (this.backoff.attempts >= this._reconnectionAttempts)
			this.backoff.reset(),
				this.emitReserved("reconnect_failed"),
				(this._reconnecting = !1);
		else {
			const a = this.backoff.duration();
			this._reconnecting = !0;
			const s = this.setTimeoutFn(() => {
				this.skipReconnect ||
					(this.emitReserved("reconnect_attempt", this.backoff.attempts),
					!this.skipReconnect &&
						this.open((n) => {
							n
								? ((this._reconnecting = !1),
									this.reconnect(),
									this.emitReserved("reconnect_error", n))
								: this.onreconnect();
						}));
			}, a);
			this.opts.autoUnref && s.unref(),
				this.subs.push(() => {
					this.clearTimeoutFn(s);
				});
		}
	}
	onreconnect() {
		const t = this.backoff.attempts;
		(this._reconnecting = !1),
			this.backoff.reset(),
			this.emitReserved("reconnect", t);
	}
}
const pl = {};
function si(e, t) {
	typeof e == "object" && ((t = e), (e = void 0)), (t = t || {});
	const a = a0(e, t.path || "/socket.io"),
		s = a.source,
		n = a.id,
		i = a.path,
		c = pl[n] && i in pl[n].nsps,
		r = t.forceNew || t["force new connection"] || t.multiplex === !1 || c;
	let o;
	return (
		r ? (o = new jo(s, t)) : (pl[n] || (pl[n] = new jo(s, t)), (o = pl[n])),
		a.query && !t.query && (t.query = a.queryKey),
		o.socket(a.path, t)
	);
}
Object.assign(si, { Manager: jo, Socket: px, io: si, connect: si });
const Ve = si({ autoConnect: !1 }),
	Cf = {
		isSyncing: !1,
		progress: 0,
		contactsCount: 0,
		chatsCount: 0,
		messagesCount: 0,
		isComplete: !1,
	};
function p0(e) {
	return e === "connected"
		? "badge-success"
		: e === "connecting"
			? "badge-warning"
			: e === "qr"
				? "badge-info"
				: "badge-error";
}
function x0(e) {
	return e === "connected"
		? "fa-circle-check"
		: e === "connecting"
			? "fa-spinner fa-spin"
			: e === "qr"
				? "fa-qrcode"
				: "fa-circle-xmark";
}
function g0() {
	var x;
	const [e, t] = f.useState({ status: "disconnected" }),
		[a, s] = f.useState(Cf),
		[n, i] = f.useState(null),
		[c, r] = f.useState(!1),
		{ toasts: o, notify: u, dismiss: h } = nc();
	f.useEffect(() => {
		async function g() {
			try {
				const p = await (await Z("/session/status")).json();
				p.success && (t(p.data), s(p.data.sync || Cf));
			} catch {
				u("Failed to load session status", "error");
			}
		}
		const N = (d) => {
				d &&
					(t((p) => ({ ...p, ...d })),
					d.sync && s(d.sync),
					d.status && d.status !== "qr" && i(null));
			},
			E = (d) => {
				d && (i(d.qr || null), t((p) => ({ ...p, status: "qr" })));
			},
			j = (d) => {
				d && s(d);
			};
		return (
			g(),
			Ve.connect(),
			Ve.on("wa:session", N),
			Ve.on("wa:qr", E),
			Ve.on("wa:sync:progress", j),
			() => {
				Ve.off("wa:session", N),
					Ve.off("wa:qr", E),
					Ve.off("wa:sync:progress", j);
			}
		);
	}, []);
	async function m(g, N) {
		r(!0);
		try {
			const j = await (await Z(g, { method: "POST" })).json();
			j.success
				? (u(
						g === "/session/refresh" && j.data
							? `Data refreshed: ${j.data.contacts} contacts, ${j.data.groups} groups`
							: j.message,
						"success",
					),
					g === "/session/logout" && i(null))
				: u(j.error, "error");
		} catch {
			u(N, "error");
		} finally {
			r(!1);
		}
	}
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8",
			children: [
				l.jsxs("div", {
					className: "mb-8",
					children: [
						l.jsxs("h1", {
							className: "text-3xl font-bold flex items-center gap-3",
							children: [
								l.jsx("i", {
									className: "fa-solid fa-mobile-screen text-primary",
								}),
								"Session Management",
							],
						}),
						l.jsx("p", {
							className: "text-base-content/60 mt-1",
							children: "Connect and manage your WhatsApp session",
						}),
					],
				}),
				l.jsxs("div", {
					className: "grid grid-cols-1 lg:grid-cols-2 gap-8",
					children: [
						l.jsx("div", {
							className:
								"card bg-base-100 shadow-xl card-hover animate-fade-in-up",
							children: l.jsxs("div", {
								className: "card-body",
								children: [
									l.jsxs("h2", {
										className: "card-title gap-2",
										children: [
											l.jsx("i", { className: "fa-solid fa-signal text-info" }),
											"Connection Status",
										],
									}),
									l.jsxs("div", {
										className: "flex items-center gap-4 mt-4",
										children: [
											l.jsxs("div", {
												className: `badge badge-lg gap-2 ${p0(e.status)}`,
												children: [
													l.jsx("i", { className: `fa-solid ${x0(e.status)}` }),
													l.jsx("span", { children: e.status }),
												],
											}),
											((x = e.retry) == null ? void 0 : x.isRetrying) &&
												l.jsxs("div", {
													className:
														"text-sm text-warning flex items-center gap-2",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-rotate fa-spin",
														}),
														"Retry attempt ",
														e.retry.attempts,
														"/",
														e.retry.maxAttempts,
													],
												}),
										],
									}),
									e.status === "connected" &&
										l.jsxs(l.Fragment, {
											children: [
												l.jsxs("div", {
													className:
														"mt-6 space-y-3 bg-base-200/50 rounded-lg p-4",
													children: [
														l.jsxs("div", {
															className: "flex items-center gap-3",
															children: [
																l.jsx("i", {
																	className: "fa-solid fa-phone text-primary",
																}),
																l.jsx("span", {
																	className: "font-semibold",
																	children: "Phone:",
																}),
																l.jsx("span", {
																	className: "font-mono",
																	children: e.phoneNumber || "Unknown",
																}),
															],
														}),
														l.jsxs("div", {
															className: "flex items-center gap-3",
															children: [
																l.jsx("i", {
																	className: "fa-solid fa-user text-primary",
																}),
																l.jsx("span", {
																	className: "font-semibold",
																	children: "Name:",
																}),
																l.jsx("span", {
																	children: e.name || "Unknown",
																}),
															],
														}),
														l.jsxs("div", {
															className: "flex items-center gap-3",
															children: [
																l.jsx("i", {
																	className: "fa-solid fa-clock text-primary",
																}),
																l.jsx("span", {
																	className: "font-semibold",
																	children: "Connected:",
																}),
																l.jsx("span", {
																	className: "text-sm",
																	children: e.lastConnected
																		? new Date(e.lastConnected).toLocaleString()
																		: "Unknown",
																}),
															],
														}),
													],
												}),
												(a.isSyncing ||
													(a.isComplete && a.contactsCount > 0)) &&
													l.jsxs("div", {
														className:
															"mt-4 bg-base-200/50 rounded-lg p-4 animate-fade-in-up",
														children: [
															l.jsxs("div", {
																className:
																	"flex items-center justify-between mb-2",
																children: [
																	l.jsxs("div", {
																		className: "flex items-center gap-2",
																		children: [
																			l.jsx("i", {
																				className: `fa-solid ${a.isSyncing ? "fa-sync fa-spin text-info" : "fa-check-circle text-success"}`,
																			}),
																			l.jsx("span", {
																				className: "font-semibold",
																				children: a.isSyncing
																					? "Syncing Data..."
																					: "Sync Complete",
																			}),
																		],
																	}),
																	l.jsxs("span", {
																		className: "text-sm font-mono",
																		children: [a.progress, "%"],
																	}),
																],
															}),
															l.jsx("div", {
																className:
																	"w-full bg-base-300 rounded-full h-2.5 mb-3",
																children: l.jsx("div", {
																	className: `h-2.5 rounded-full transition-all duration-500 ease-out ${a.isComplete ? "bg-success" : "bg-info"}`,
																	style: { width: `${a.progress}%` },
																}),
															}),
															l.jsxs("div", {
																className:
																	"flex items-center justify-center gap-4 text-sm text-base-content/70",
																children: [
																	l.jsxs("div", {
																		className: "flex items-center gap-1",
																		children: [
																			l.jsx("i", {
																				className:
																					"fa-solid fa-address-book text-xs",
																			}),
																			a.contactsCount,
																			" contacts",
																		],
																	}),
																	l.jsxs("div", {
																		className: "flex items-center gap-1",
																		children: [
																			l.jsx("i", {
																				className:
																					"fa-solid fa-comments text-xs",
																			}),
																			a.chatsCount,
																			" chats",
																		],
																	}),
																	a.messagesCount > 0 &&
																		l.jsxs("div", {
																			className: "flex items-center gap-1",
																			children: [
																				l.jsx("i", {
																					className:
																						"fa-solid fa-envelope text-xs",
																				}),
																				a.messagesCount,
																				" messages",
																			],
																		}),
																],
															}),
														],
													}),
											],
										}),
									l.jsxs("div", {
										className: "card-actions justify-end mt-6",
										children: [
											["disconnected", "logged_out"].includes(e.status) &&
												l.jsx("button", {
													className: "btn btn-primary gap-2",
													onClick: () =>
														m("/session/connect", "Failed to connect"),
													disabled: c,
													children: c
														? l.jsx("span", {
																className: "loading loading-spinner",
															})
														: l.jsxs(l.Fragment, {
																children: [
																	l.jsx("i", { className: "fa-solid fa-plug" }),
																	"Connect",
																],
															}),
												}),
											e.status === "connected" &&
												l.jsx("button", {
													className: "btn btn-error gap-2",
													onClick: () =>
														window.confirm(
															"Are you sure you want to logout? You will need to scan the QR code again.",
														) && m("/session/logout", "Failed to logout"),
													disabled: c,
													children: c
														? l.jsx("span", {
																className: "loading loading-spinner",
															})
														: l.jsxs(l.Fragment, {
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-right-from-bracket",
																	}),
																	"Logout",
																],
															}),
												}),
											l.jsxs("button", {
												className: "btn btn-ghost gap-2",
												onClick: () =>
													m("/session/refresh", "Failed to refresh data"),
												disabled: c || e.status !== "connected",
												children: [
													l.jsx("i", {
														className: "fa-solid fa-arrows-rotate",
													}),
													"Refresh Data",
												],
											}),
										],
									}),
								],
							}),
						}),
						l.jsx("div", {
							className:
								"card bg-base-100 shadow-xl card-hover animate-fade-in-up",
							children: l.jsxs("div", {
								className: "card-body items-center text-center",
								children: [
									l.jsxs("h2", {
										className: "card-title gap-2",
										children: [
											l.jsx("i", { className: "fa-solid fa-qrcode text-info" }),
											"QR Code",
										],
									}),
									e.status === "qr" &&
										n &&
										l.jsxs("div", {
											className: "mt-4 animate-scale-up",
											children: [
												l.jsx("img", {
													src: n,
													alt: "WhatsApp QR Code",
													className:
														"max-w-70 mx-auto border-4 border-primary/20 rounded-xl shadow-lg",
												}),
												l.jsxs("p", {
													className:
														"text-sm text-base-content/60 mt-4 flex items-center justify-center gap-2",
													children: [
														l.jsx("i", {
															className: "fa-brands fa-whatsapp text-success",
														}),
														"Scan this QR code with WhatsApp on your phone",
													],
												}),
											],
										}),
									e.status === "connected" &&
										l.jsxs("div", {
											className: "py-8",
											children: [
												l.jsx("div", {
													className: "text-success mb-4",
													children: l.jsx("i", {
														className:
															"fa-solid fa-circle-check text-7xl animate-bounce-in",
													}),
												}),
												l.jsx("p", {
													className: "text-lg font-semibold",
													children: "Session is active",
												}),
												l.jsx("p", {
													className: "text-sm text-base-content/60 mt-2",
													children:
														"You're connected and ready to send messages",
												}),
											],
										}),
									e.status === "connecting" &&
										l.jsxs("div", {
											className: "py-8",
											children: [
												l.jsx("span", {
													className:
														"loading loading-spinner loading-lg text-primary",
												}),
												l.jsx("p", {
													className: "mt-4 font-medium",
													children: "Connecting to WhatsApp...",
												}),
												l.jsx("p", {
													className: "text-sm text-base-content/60 mt-2",
													children:
														"Please wait while we establish a connection",
												}),
											],
										}),
									["disconnected", "logged_out"].includes(e.status) &&
										l.jsxs("div", {
											className: "py-8 text-base-content/60",
											children: [
												l.jsx("i", {
													className:
														"fa-solid fa-plug-circle-xmark text-6xl opacity-30 mb-4",
												}),
												l.jsx("p", {
													className: "font-medium",
													children: "No active session",
												}),
												l.jsx("p", {
													className: "text-sm mt-2",
													children: 'Click "Connect" to start a new session',
												}),
											],
										}),
								],
							}),
						}),
					],
				}),
				l.jsx(ic, { toasts: o, onDismiss: h }),
			],
		}),
	});
}
const b0 = ["all", "pending", "scheduled", "processing", "completed", "failed"],
	y0 = {
		all: "fa-list",
		pending: "fa-clock",
		scheduled: "fa-calendar-check",
		processing: "fa-spinner",
		completed: "fa-check",
		failed: "fa-xmark",
	},
	v0 = {
		text: "fa-message",
		image: "fa-image",
		video: "fa-video",
		audio: "fa-music",
	},
	j0 = {
		completed: "badge-success",
		failed: "badge-error",
		pending: "badge-primary",
		scheduled: "badge-warning",
		processing: "badge-info",
		cancelled: "badge-neutral",
	},
	N0 = 20,
	S0 = [
		{
			key: "pending",
			label: "Pending",
			icon: "fa-clock-rotate-left",
			color: "text-primary",
		},
		{
			key: "processing",
			label: "Processing",
			icon: "fa-spinner",
			color: "text-warning",
		},
		{
			key: "completed",
			label: "Completed",
			icon: "fa-circle-check",
			color: "text-success",
		},
		{
			key: "failed",
			label: "Failed",
			icon: "fa-circle-xmark",
			color: "text-error",
		},
	];
function Tf(e) {
	return new Date(e.getTime() - e.getTimezoneOffset() * 6e4)
		.toISOString()
		.slice(0, 16);
}
function w0() {
	const [e, t] = tx(),
		a = f.useRef(null),
		[s, n] = f.useState({
			jobs: [],
			stats: {},
			currentPage: 1,
			currentStatus: "all",
		}),
		[i, c] = f.useState(null),
		[r, o] = f.useState(null),
		[u, h] = f.useState(null),
		[m, x] = f.useState(""),
		{ toasts: g, notify: N, dismiss: E } = nc(),
		j = e.get("status") || "all",
		d = Number(e.get("page") || 1);
	async function p() {
		try {
			const S = new URLSearchParams({ page: String(d) });
			j !== "all" && S.set("status", j);
			const H = await (await Z(`/queue?${S}`)).json();
			if (!H.success) throw new Error(H.error || "Failed to load queue");
			n(H.data), c(null);
		} catch (S) {
			c(S.message);
		}
	}
	f.useEffect(() => {
		p();
		const S = () => p();
		return (
			Ve.connect(),
			Ve.on("wa:job:completed", S),
			Ve.on("wa:job:failed", S),
			() => {
				Ve.off("wa:job:completed", S), Ve.off("wa:job:failed", S);
			}
		);
	}, [j, d]),
		f.useEffect(() => {
			if (r === null) return;
			const S = () => o(null);
			return (
				window.addEventListener("click", S),
				() => window.removeEventListener("click", S)
			);
		}, [r]);
	function b(S) {
		t(S === "all" ? {} : { status: S });
	}
	function v(S) {
		const z = {};
		j !== "all" && (z.status = j), S > 1 && (z.page = String(S)), t(z);
	}
	async function R(S, z, H) {
		o(null);
		try {
			const Y = await (await Z(S, z)).json();
			if (!Y.success) throw new Error(Y.error || "Request failed");
			c(null), await p(), H && N(H, "success");
		} catch (w) {
			c(w.message), N(w.message, "error");
		}
	}
	function T(S) {
		var z;
		o(null), h(S), x(Tf(new Date())), (z = a.current) == null || z.showModal();
	}
	function D() {
		var S;
		if (!m) {
			N("Please select a date and time", "error");
			return;
		}
		(S = a.current) == null || S.close(),
			R(
				`/queue/${u}/reschedule`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ scheduleAt: new Date(m).toISOString() }),
				},
				"Job rescheduled successfully",
			);
	}
	function L(S) {
		return (
			S.jid === "status@broadcast" &&
			S.message_key &&
			S.status === "completed" &&
			!S.status_deleted &&
			(Date.now() - new Date(S.created_at).getTime()) / 36e5 <= 24
		);
	}
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8 flex flex-col flex-1",
			children: [
				l.jsxs("div", {
					className:
						"flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8",
					children: [
						l.jsxs("div", {
							children: [
								l.jsxs("h1", {
									className: "text-3xl font-bold flex items-center gap-3",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-list-check text-primary",
										}),
										"Message Queue",
									],
								}),
								l.jsx("p", {
									className: "text-base-content/60 mt-1",
									children: "Manage and monitor your message jobs",
								}),
							],
						}),
						l.jsxs(ue, {
							to: "/compose",
							className: "btn btn-primary gap-2 w-full sm:w-auto",
							children: [
								l.jsx("i", { className: "fa-solid fa-plus" }),
								"Compose New",
							],
						}),
					],
				}),
				l.jsx("div", {
					className: "grid grid-cols-2 md:grid-cols-4 gap-4 mb-8",
					children: S0.map((S) =>
						l.jsxs(
							"div",
							{
								className: "stat bg-base-100 rounded-box shadow-md p-4",
								children: [
									l.jsx("div", {
										className: `stat-figure ${S.color}`,
										children: l.jsx("i", {
											className: `fa-solid ${S.icon} text-2xl`,
										}),
									}),
									l.jsx("div", {
										className: "stat-title text-xs",
										children: S.label,
									}),
									l.jsx("div", {
										className: `stat-value ${S.color} text-2xl`,
										children: s.stats[S.key] || 0,
									}),
								],
							},
							S.key,
						),
					),
				}),
				l.jsx("div", {
					className: "flex flex-wrap gap-2 mb-6",
					children: b0.map((S) =>
						l.jsxs(
							"button",
							{
								className: `btn btn-sm gap-2 ${j === S ? "btn-primary" : "btn-ghost"}`,
								onClick: () => b(S),
								children: [
									l.jsx("i", { className: `fa-solid ${y0[S]}` }),
									S[0].toUpperCase() + S.slice(1),
								],
							},
							S,
						),
					),
				}),
				i &&
					l.jsxs("div", {
						className: "alert alert-error mb-6",
						children: [
							l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
							l.jsx("span", { children: i }),
							l.jsx("button", {
								className: "btn btn-sm btn-ghost",
								onClick: () => c(null),
								children: l.jsx("i", { className: "fa-solid fa-xmark" }),
							}),
						],
					}),
				l.jsx("div", {
					className:
						"card flex flex-col flex-1 bg-base-100 shadow-xl animate-fade-in-up",
					children: l.jsx("div", {
						className: "card-body flex flex-col p-0 gap-0",
						children:
							s.jobs.length > 0
								? l.jsxs(l.Fragment, {
										children: [
											l.jsx("div", {
												className: "flex-1 overflow-x-auto px-2 sm:px-6",
												children: l.jsxs("table", {
													className: "table table-zebra w-full",
													children: [
														l.jsx("thead", {
															children: l.jsxs("tr", {
																children: [
																	l.jsx("th", {
																		className: "hidden md:table-cell",
																		children: "Job ID",
																	}),
																	l.jsx("th", { children: "To" }),
																	l.jsx("th", { children: "Type" }),
																	l.jsx("th", {
																		className: "hidden lg:table-cell",
																		children: "Source",
																	}),
																	l.jsx("th", { children: "Status" }),
																	l.jsx("th", {
																		className: "hidden lg:table-cell",
																		children: "Attempts",
																	}),
																	l.jsx("th", {
																		className: "hidden md:table-cell",
																		children: "Created",
																	}),
																	l.jsx("th", {
																		className: "text-right",
																		children: "Actions",
																	}),
																],
															}),
														}),
														l.jsx("tbody", {
															children: s.jobs.map((S) =>
																l.jsx(
																	E0,
																	{
																		job: S,
																		menuOpen: r === S.job_id,
																		onMenu: (z) => {
																			z.stopPropagation(),
																				o(r === S.job_id ? null : S.job_id);
																		},
																		onCancel: () =>
																			window.confirm(
																				"Are you sure you want to cancel this job?",
																			) &&
																			R(
																				`/queue/${S.job_id}/cancel`,
																				{ method: "POST" },
																				"Job cancelled successfully",
																			),
																		onDelete: () =>
																			window.confirm(
																				"Are you sure you want to delete this job?",
																			) &&
																			R(
																				`/queue/${S.job_id}`,
																				{ method: "DELETE" },
																				"Job deleted successfully",
																			),
																		onStatusDelete: () =>
																			window.confirm(
																				"Are you sure you want to delete this status from WhatsApp? This will remove it for all viewers.",
																			) &&
																			R(
																				`/queue/${S.job_id}/status`,
																				{ method: "DELETE" },
																				"Status deleted from WhatsApp successfully",
																			),
																		onReschedule: () => T(S.job_id),
																		showStatusDelete: L(S),
																	},
																	S.job_id,
																),
															),
														}),
													],
												}),
											}),
											l.jsx("div", {
												className:
													"flex justify-center py-4 border-t border-base-200",
												children: l.jsxs("div", {
													className: "join",
													children: [
														s.currentPage > 1 &&
															l.jsx("button", {
																className: "join-item btn",
																onClick: () => v(s.currentPage - 1),
																children: "Previous",
															}),
														l.jsxs("button", {
															className: "join-item btn btn-disabled",
															children: ["Page ", s.currentPage],
														}),
														s.jobs.length === N0 &&
															l.jsx("button", {
																className: "join-item btn",
																onClick: () => v(s.currentPage + 1),
																children: "Next",
															}),
													],
												}),
											}),
										],
									})
								: l.jsxs("div", {
										className: "text-center py-12 text-base-content/60",
										children: [
											l.jsx("i", {
												className: "fa-solid fa-inbox text-6xl mb-4 opacity-30",
											}),
											l.jsx("p", {
												className: "text-xl",
												children: "No messages in queue",
											}),
											l.jsxs(ue, {
												to: "/compose",
												className: "btn btn-primary mt-4 gap-2",
												children: [
													l.jsx("i", {
														className: "fa-solid fa-pen-to-square",
													}),
													"Send a message",
												],
											}),
										],
									}),
					}),
				}),
				l.jsxs("dialog", {
					ref: a,
					className: "modal modal-bottom sm:modal-middle",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-calendar-pen text-primary",
										}),
										"Reschedule Message",
									],
								}),
								l.jsxs("div", {
									className: "form-control mt-4",
									children: [
										l.jsx("label", {
											className: "label",
											children: l.jsx("span", {
												className: "label-text",
												children: "New Schedule Time",
											}),
										}),
										l.jsx("input", {
											type: "datetime-local",
											className: "input input-bordered",
											value: m,
											min: Tf(new Date()),
											onChange: (S) => x(S.target.value),
										}),
									],
								}),
								l.jsxs("div", {
									className: "modal-action",
									children: [
										l.jsx("button", {
											type: "button",
											className: "btn",
											onClick: () => {
												var S;
												return (S = a.current) == null ? void 0 : S.close();
											},
											children: "Cancel",
										}),
										l.jsxs("button", {
											type: "button",
											className: "btn btn-primary gap-2",
											onClick: D,
											children: [
												l.jsx("i", { className: "fa-solid fa-check" }),
												"Reschedule",
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsx(ic, { toasts: g, onDismiss: E }),
			],
		}),
	});
}
function E0({
	job: e,
	menuOpen: t,
	onMenu: a,
	onCancel: s,
	onDelete: n,
	onStatusDelete: i,
	onReschedule: c,
	showStatusDelete: r,
}) {
	return l.jsxs(l.Fragment, {
		children: [
			l.jsxs("tr", {
				className: "hover",
				children: [
					l.jsx("td", {
						className: "hidden md:table-cell font-mono text-xs",
						children: l.jsxs("span", {
							className: "badge badge-ghost",
							children: [e.job_id.substring(0, 8), "..."],
						}),
					}),
					l.jsx("td", {
						className:
							"max-w-[160px] sm:max-w-[200px] truncate font-mono text-sm",
						children: l.jsxs("div", {
							className: "flex flex-col gap-1",
							children: [
								l.jsx("span", {
									className: "truncate",
									children: e.recipient_name || "Unknown",
								}),
								l.jsx("span", {
									className: "text-xs text-base-content/60",
									children: e.recipient_phone,
								}),
							],
						}),
					}),
					l.jsx("td", {
						children: l.jsxs("span", {
							className: "badge badge-outline gap-1",
							children: [
								l.jsx("i", {
									className: `fa-solid ${v0[e.type] || "fa-file"}`,
								}),
								e.type,
							],
						}),
					}),
					l.jsx("td", {
						className: "hidden lg:table-cell",
						children:
							e.source === "api"
								? l.jsxs("span", {
										className: "badge badge-info badge-sm gap-1",
										children: [
											l.jsx("i", { className: "fa-solid fa-code" }),
											" API",
										],
									})
								: l.jsxs("span", {
										className: "badge badge-ghost badge-sm gap-1",
										children: [
											l.jsx("i", { className: "fa-solid fa-desktop" }),
											" Dashboard",
										],
									}),
					}),
					l.jsx("td", {
						children: l.jsxs("div", {
							className: "flex items-center gap-2",
							children: [
								l.jsx("span", {
									className: `badge gap-1 ${j0[e.status] || ""}`,
									children: e.status,
								}),
								e.status_deleted &&
									l.jsxs("span", {
										className: "badge badge-warning gap-1",
										title: "Status deleted from WhatsApp",
										children: [
											l.jsx("i", {
												className: "fa-solid fa-eye-slash text-xs",
											}),
											"deleted",
										],
									}),
							],
						}),
					}),
					l.jsxs("td", {
						className: "hidden lg:table-cell",
						children: [e.attempts, "/", e.max_attempts],
					}),
					l.jsx("td", {
						className: "hidden md:table-cell text-sm max-w-[200px] truncate",
						children: new Date(e.created_at).toLocaleString(),
					}),
					l.jsx("td", {
						className: "text-right",
						children: l.jsxs("div", {
							className: `dropdown dropdown-end${t ? " dropdown-open" : ""}`,
							children: [
								l.jsx("button", {
									type: "button",
									className: "btn btn-ghost btn-sm",
									onClick: a,
									children: l.jsx("i", {
										className: "fa-solid fa-ellipsis-vertical",
									}),
								}),
								l.jsxs("ul", {
									className:
										"dropdown-content z-50 menu p-2 shadow-lg bg-base-100 rounded-box w-48 border border-base-200",
									onClick: (o) => o.stopPropagation(),
									children: [
										["pending", "scheduled"].includes(e.status) &&
											l.jsxs(l.Fragment, {
												children: [
													l.jsx("li", {
														children: l.jsxs("button", {
															className: "gap-2",
															onClick: s,
															children: [
																l.jsx("i", {
																	className: "fa-solid fa-ban text-warning",
																}),
																"Cancel",
															],
														}),
													}),
													l.jsx("li", {
														children: l.jsxs("button", {
															className: "gap-2",
															onClick: c,
															children: [
																l.jsx("i", {
																	className:
																		"fa-solid fa-calendar-pen text-info",
																}),
																"Reschedule",
															],
														}),
													}),
												],
											}),
										r &&
											l.jsx("li", {
												children: l.jsxs("button", {
													className: "gap-2 text-warning",
													onClick: i,
													children: [
														l.jsx("i", { className: "fa-solid fa-eye-slash" }),
														"Delete Status",
													],
												}),
											}),
										l.jsx("li", {
											children: l.jsxs("button", {
												className: "gap-2 text-error",
												onClick: n,
												children: [
													l.jsx("i", { className: "fa-solid fa-trash" }),
													"Delete",
												],
											}),
										}),
									],
								}),
							],
						}),
					}),
				],
			}),
			e.last_error &&
				l.jsx("tr", {
					children: l.jsxs("td", {
						colSpan: "8",
						className: "text-error text-xs bg-error/10 py-2",
						children: [
							l.jsx("i", {
								className: "fa-solid fa-triangle-exclamation mr-2",
							}),
							"Error: ",
							e.last_error,
						],
					}),
				}),
		],
	});
}
const C0 = ["all", "trace", "debug", "info", "warn", "error", "fatal"],
	_f = {
		all: "fa-list",
		trace: "fa-bug",
		debug: "fa-magnifying-glass",
		info: "fa-circle-info",
		warn: "fa-triangle-exclamation",
		error: "fa-circle-xmark",
		fatal: "fa-skull-crossbones",
	},
	Af = {
		trace: "badge-neutral",
		debug: "badge-secondary",
		info: "badge-info",
		warn: "badge-warning",
		error: "badge-error",
		fatal: "badge-error",
	},
	T0 = [
		"auth",
		"compose",
		"campaign",
		"template",
		"contacts",
		"settings",
		"queue",
		"worker",
		"system",
	];
function _0(e) {
	return e === "success"
		? "badge-success"
		: e === "warning"
			? "badge-warning"
			: "badge-error";
}
function A0(e) {
	return e >= 500 ? "text-error" : e >= 400 ? "text-warning" : "text-success";
}
function R0() {
	const [e, t] = tx(),
		[a, s] = f.useState({
			logs: [],
			logFiles: [],
			totalLogs: 0,
			currentFile: "app.log",
			currentLevel: "all",
			currentLimit: 100,
			currentPage: 1,
		}),
		[n, i] = f.useState(null),
		c = e.toString();
	async function r() {
		try {
			const x = await (await Z(`/logs${c ? `?${c}` : ""}`)).json();
			if (!x.success) throw new Error(x.error || "Failed to load logs");
			s(x.data), i(null);
		} catch (m) {
			i(m.message);
		}
	}
	f.useEffect(() => {
		r();
	}, [c]);
	function o(m) {
		const x = new URLSearchParams(),
			g = {
				file: a.currentFile,
				level: a.currentLevel,
				limit: String(a.currentLimit),
				page: String(a.currentPage),
				...m,
			};
		Object.entries(g).forEach(([N, E]) => {
			E &&
				!(N === "level" && E === "all") &&
				!(N === "page" && E === "1") &&
				x.set(N, E);
		}),
			t(x);
	}
	async function u(m) {
		if (window.confirm(`Delete log file "${m}"?`))
			try {
				const g = await (
					await Z(`/logs/${encodeURIComponent(m)}`, { method: "DELETE" })
				).json();
				if (!g.success) throw new Error(g.error || "Failed to delete file");
				await r();
			} catch (x) {
				i(x.message);
			}
	}
	const h = Math.ceil(a.totalLogs / a.currentLimit);
	return l.jsxs(l.Fragment, {
		children: [
			n &&
				l.jsxs("div", {
					className: "alert alert-error mb-6",
					children: [
						l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
						l.jsx("span", { children: n }),
					],
				}),
			l.jsx("section", {
				className: "card bg-base-100 shadow-xl mb-6 animate-fade-in-up",
				children: l.jsxs("div", {
					className: "card-body",
					children: [
						l.jsxs("h2", {
							className: "card-title text-lg mb-4",
							children: [
								l.jsx("i", {
									className: "fa-solid fa-folder-open text-primary",
								}),
								"Log Files",
							],
						}),
						l.jsx("div", {
							className: "overflow-x-auto",
							children: l.jsxs("table", {
								className: "table table-sm",
								children: [
									l.jsx("thead", {
										children: l.jsxs("tr", {
											children: [
												l.jsx("th", { children: "File" }),
												l.jsx("th", { children: "Size" }),
												l.jsx("th", {
													className: "hidden sm:table-cell",
													children: "Last Modified",
												}),
												l.jsx("th", { children: "Actions" }),
											],
										}),
									}),
									l.jsx("tbody", {
										children: a.logFiles.length
											? a.logFiles.map((m) =>
													l.jsxs(
														"tr",
														{
															className: `hover ${m.name === a.currentFile ? "bg-primary/10" : ""}`,
															children: [
																l.jsx("td", {
																	className:
																		"font-mono max-w-[140px] sm:max-w-[180px] truncate",
																	children: l.jsxs("button", {
																		className: "link link-primary",
																		onClick: () =>
																			o({ file: m.name, page: "1" }),
																		children: [
																			l.jsx("i", {
																				className:
																					"fa-solid fa-file-lines mr-2",
																			}),
																			m.name,
																		],
																	}),
																}),
																l.jsx("td", { children: m.sizeFormatted }),
																l.jsx("td", {
																	className:
																		"hidden sm:table-cell text-sm text-base-content/70",
																	children: m.modifiedAtFormatted,
																}),
																l.jsxs("td", {
																	className: "flex gap-2",
																	children: [
																		l.jsx("a", {
																			href: `/api/logs/${encodeURIComponent(m.name)}/download`,
																			className: "btn btn-xs btn-ghost",
																			title: "Download",
																			children: l.jsx("i", {
																				className: "fa-solid fa-download",
																			}),
																		}),
																		l.jsx("button", {
																			className:
																				"btn btn-xs btn-ghost text-error",
																			title: "Delete",
																			onClick: () => u(m.name),
																			children: l.jsx("i", {
																				className: "fa-solid fa-trash",
																			}),
																		}),
																	],
																}),
															],
														},
														m.name,
													),
												)
											: l.jsx("tr", {
													children: l.jsx("td", {
														colSpan: "4",
														className: "text-center text-base-content/60",
														children: "No log files found",
													}),
												}),
									}),
								],
							}),
						}),
					],
				}),
			}),
			l.jsxs("div", {
				className: "flex flex-col gap-2 mb-6",
				children: [
					l.jsx("div", {
						className:
							"flex w-full overflow-x-auto py-1 justify-start items-center gap-2",
						children: C0.map((m) =>
							l.jsxs(
								"button",
								{
									className: `btn btn-sm gap-2 shrink-0 ${a.currentLevel === m ? (m === "all" ? "btn-primary" : m === "fatal" ? "btn-error btn-outline" : Af[m]) : "btn-ghost"}`,
									onClick: () => o({ level: m, page: "1" }),
									children: [
										l.jsx("i", { className: `fa-solid ${_f[m]}` }),
										m[0].toUpperCase() + m.slice(1),
									],
								},
								m,
							),
						),
					}),
					l.jsxs("div", {
						className: "flex w-full flex-wrap justify-start items-center gap-2",
						children: [
							l.jsx("span", {
								className: "text-sm text-base-content/60",
								children: "Per page:",
							}),
							l.jsx("div", {
								className: "join",
								children: [100, 250, 500].map((m) =>
									l.jsx(
										"button",
										{
											className: `join-item btn btn-xs ${a.currentLimit === m ? "btn-active" : ""}`,
											onClick: () => o({ limit: String(m), page: "1" }),
											children: m,
										},
										m,
									),
								),
							}),
						],
					}),
				],
			}),
			l.jsxs("div", {
				className:
					"mb-4 flex w-full flex-col items-start justify-center gap-1 text-sm text-base-content/70",
				children: [
					l.jsxs("span", {
						children: [
							l.jsx("i", { className: "fa-solid fa-file-lines mr-1" }),
							"Viewing: ",
							l.jsx("strong", { children: a.currentFile }),
						],
					}),
					l.jsxs("span", {
						children: [
							l.jsx("i", { className: "fa-solid fa-hashtag mr-1" }),
							"Total: ",
							l.jsx("strong", { children: a.totalLogs }),
							" entries",
						],
					}),
				],
			}),
			l.jsx("section", {
				className: "card bg-base-100 shadow-xl animate-fade-in-up",
				children: l.jsx("div", {
					className: "card-body p-0 sm:p-6",
					children: a.logs.length
						? l.jsxs(l.Fragment, {
								children: [
									l.jsx("div", {
										className: "overflow-x-auto",
										children: l.jsxs("table", {
											className: "table table-zebra table-sm",
											children: [
												l.jsx("thead", {
													children: l.jsxs("tr", {
														children: [
															l.jsx("th", { children: "Time" }),
															l.jsx("th", { children: "Level" }),
															l.jsx("th", {
																className: "hidden md:table-cell",
																children: "Module",
															}),
															l.jsx("th", { children: "Message" }),
														],
													}),
												}),
												l.jsx("tbody", {
													children: a.logs.map((m, x) =>
														l.jsxs(
															"tr",
															{
																className: "hover",
																children: [
																	l.jsxs("td", {
																		className:
																			"text-xs font-mono whitespace-nowrap",
																		children: [
																			l.jsx("i", {
																				className:
																					"fa-regular fa-clock mr-1 text-base-content/50",
																			}),
																			new Date(m.time).toLocaleString(),
																		],
																	}),
																	l.jsx("td", {
																		children: l.jsxs("span", {
																			className: `badge gap-1 flex items-center justify-center ${Af[m.levelLabel] || ""}`,
																			children: [
																				l.jsx("i", {
																					className: `fa-solid ${_f[m.levelLabel] || "fa-circle-info"}`,
																				}),
																				m.levelLabel,
																			],
																		}),
																	}),
																	l.jsx("td", {
																		className:
																			"hidden md:table-cell font-medium text-sm",
																		children: m.module
																			? l.jsx("span", {
																					className:
																						"badge badge-ghost badge-sm",
																					children: m.module,
																				})
																			: l.jsx("span", {
																					className: "text-base-content/40",
																					children: "-",
																				}),
																	}),
																	l.jsxs("td", {
																		className:
																			"max-w-[220px] sm:max-w-lg truncate",
																		children: [
																			m.msg &&
																				l.jsxs("span", {
																					className: "text-sm",
																					children: [
																						m.msg.substring(0, 150),
																						m.msg.length > 150 ? "..." : "",
																					],
																				}),
																			m.err &&
																				l.jsxs("div", {
																					className: "text-xs text-error mt-1",
																					children: [
																						l.jsxs("strong", {
																							children: [m.err.type, ":"],
																						}),
																						" ",
																						m.err.message,
																					],
																				}),
																		],
																	}),
																],
															},
															`${m.time}-${x}`,
														),
													),
												}),
											],
										}),
									}),
									h > 1 &&
										l.jsx("div", {
											className: "flex justify-center mt-6 pb-4 sm:pb-0",
											children: l.jsxs("div", {
												className: "join",
												children: [
													a.currentPage > 1 &&
														l.jsx("button", {
															className: "join-item btn",
															onClick: () =>
																o({ page: String(a.currentPage - 1) }),
															children: l.jsx("i", {
																className: "fa-solid fa-chevron-left",
															}),
														}),
													l.jsxs("button", {
														className: "join-item btn btn-disabled",
														children: ["Page ", a.currentPage, " of ", h],
													}),
													a.currentPage < h &&
														l.jsx("button", {
															className: "join-item btn",
															onClick: () =>
																o({ page: String(a.currentPage + 1) }),
															children: l.jsx("i", {
																className: "fa-solid fa-chevron-right",
															}),
														}),
												],
											}),
										}),
								],
							})
						: l.jsxs("div", {
								className: "text-center py-12 text-base-content/60",
								children: [
									l.jsx("i", {
										className: "fa-solid fa-scroll text-6xl opacity-30 mb-4",
									}),
									l.jsx("p", {
										className: "text-xl",
										children: "No logs found",
									}),
									l.jsx("p", {
										className: "text-sm mt-2 opacity-70",
										children:
											a.currentLevel !== "all"
												? `No ${a.currentLevel} level logs in this file`
												: "Logs will appear here as events occur",
									}),
								],
							}),
				}),
			}),
		],
	});
}
function O0() {
	const [e, t] = f.useState([]),
		[a, s] = f.useState(0),
		[n, i] = f.useState(1),
		[c, r] = f.useState(1),
		[o, u] = f.useState({ q: "", category: "", result: "", user: "" }),
		[h, m] = f.useState({ q: "", category: "", result: "", user: "" }),
		[x, g] = f.useState(null);
	async function N(d, p) {
		try {
			const b = new URLSearchParams({ ...p, page: d }).toString(),
				v = await kt(`/audit?${b}`);
			t(v.logs || []),
				s(v.total || 0),
				i(v.pages || 1),
				r(v.currentPage || 1),
				u(v.filters || p);
		} catch (b) {
			g(b.message || "Failed to load audit log");
		}
	}
	f.useEffect(() => {
		N(1, { q: "", category: "", result: "", user: "" });
	}, []);
	function E(d) {
		d.preventDefault(), N(1, h);
	}
	function j() {
		const d = { q: "", category: "", result: "", user: "" };
		m(d), N(1, d);
	}
	return l.jsxs(l.Fragment, {
		children: [
			l.jsxs("div", {
				className:
					"flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4",
				children: [
					l.jsxs("p", {
						className: "text-base-content/60 text-sm",
						children: [
							"Every action, who did it, when, and how it went. Total: ",
							l.jsx("strong", { children: a.toLocaleString() }),
							" entries.",
						],
					}),
					l.jsxs("button", {
						className: "btn btn-ghost btn-sm gap-1 shrink-0",
						onClick: () => N(c, o),
						children: [
							l.jsx("i", { className: "fa-solid fa-arrows-rotate" }),
							" Refresh",
						],
					}),
				],
			}),
			x &&
				l.jsx("div", {
					className: "alert alert-error mb-6",
					children: l.jsx("span", { children: x }),
				}),
			l.jsx("form", {
				onSubmit: E,
				className: "card bg-base-100 border border-base-200 shadow mb-6",
				children: l.jsx("div", {
					className: "card-body p-4",
					children: l.jsxs("div", {
						className: "flex flex-wrap gap-3 items-end",
						children: [
							l.jsxs("div", {
								className: "form-control flex-1 min-w-[160px]",
								children: [
									l.jsx("label", {
										className: "label py-0",
										children: l.jsx("span", {
											className: "label-text text-xs",
											children: "Search",
										}),
									}),
									l.jsx("input", {
										type: "text",
										value: h.q,
										onChange: (d) => m({ ...h, q: d.target.value }),
										className: "input input-sm input-bordered",
										placeholder: "URL, action...",
									}),
								],
							}),
							l.jsxs("div", {
								className: "form-control",
								children: [
									l.jsx("label", {
										className: "label py-0",
										children: l.jsx("span", {
											className: "label-text text-xs",
											children: "Category",
										}),
									}),
									l.jsxs("select", {
										value: h.category,
										onChange: (d) => m({ ...h, category: d.target.value }),
										className: "select select-sm select-bordered",
										children: [
											l.jsx("option", { value: "", children: "All" }),
											T0.map((d) =>
												l.jsx("option", { value: d, children: d }, d),
											),
										],
									}),
								],
							}),
							l.jsxs("div", {
								className: "form-control",
								children: [
									l.jsx("label", {
										className: "label py-0",
										children: l.jsx("span", {
											className: "label-text text-xs",
											children: "Result",
										}),
									}),
									l.jsxs("select", {
										value: h.result,
										onChange: (d) => m({ ...h, result: d.target.value }),
										className: "select select-sm select-bordered",
										children: [
											l.jsx("option", { value: "", children: "All" }),
											l.jsx("option", {
												value: "success",
												children: "✅ Success",
											}),
											l.jsx("option", {
												value: "warning",
												children: "⚠️ Warning",
											}),
											l.jsx("option", {
												value: "failure",
												children: "❌ Failure",
											}),
										],
									}),
								],
							}),
							l.jsxs("div", {
								className: "form-control",
								children: [
									l.jsx("label", {
										className: "label py-0",
										children: l.jsx("span", {
											className: "label-text text-xs",
											children: "User",
										}),
									}),
									l.jsx("input", {
										type: "text",
										value: h.user,
										onChange: (d) => m({ ...h, user: d.target.value }),
										className: "input input-sm input-bordered w-28",
										placeholder: "username",
									}),
								],
							}),
							l.jsxs("button", {
								type: "submit",
								className: "btn btn-sm btn-primary gap-1 self-end",
								children: [
									l.jsx("i", { className: "fa-solid fa-filter" }),
									" Filter",
								],
							}),
							l.jsx("button", {
								type: "button",
								className: "btn btn-sm btn-ghost self-end",
								onClick: j,
								children: "Clear",
							}),
						],
					}),
				}),
			}),
			l.jsx("div", {
				className: "card bg-base-100 border border-base-200 shadow",
				children: l.jsxs("div", {
					className: "card-body p-0",
					children: [
						l.jsx("div", {
							className: "overflow-x-auto",
							children: l.jsxs("table", {
								className: "table table-sm table-zebra",
								children: [
									l.jsx("thead", {
										children: l.jsxs("tr", {
											children: [
												l.jsx("th", { children: "Time" }),
												l.jsx("th", { children: "User" }),
												l.jsx("th", { children: "Action" }),
												l.jsx("th", {
													className: "hidden sm:table-cell",
													children: "Category",
												}),
												l.jsx("th", { children: "Result" }),
												l.jsx("th", {
													className: "hidden md:table-cell",
													children: "Method",
												}),
												l.jsx("th", {
													className: "hidden lg:table-cell",
													children: "URL",
												}),
												l.jsx("th", {
													className: "hidden md:table-cell",
													children: "Status",
												}),
												l.jsx("th", {
													className: "hidden lg:table-cell",
													children: "IP",
												}),
												l.jsx("th", {
													className: "hidden lg:table-cell",
													children: "Duration",
												}),
											],
										}),
									}),
									l.jsxs("tbody", {
										children: [
											e.length === 0 &&
												l.jsx("tr", {
													children: l.jsxs("td", {
														colSpan: "10",
														className: "text-center py-12 text-base-content/40",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-inbox text-4xl block mb-3",
															}),
															"No audit logs found",
														],
													}),
												}),
											e.map((d) =>
												l.jsxs(
													"tr",
													{
														className: "hover",
														children: [
															l.jsx("td", {
																className:
																	"text-xs whitespace-nowrap text-base-content/60",
																children: new Date(
																	d.timestamp,
																).toLocaleString(),
															}),
															l.jsx("td", {
																children: l.jsxs("div", {
																	className: "flex items-center gap-1",
																	children: [
																		l.jsx("div", {
																			className:
																				"w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center text-primary text-xs",
																			children: l.jsx("i", {
																				className: "fa-solid fa-user",
																				style: { fontSize: 8 },
																			}),
																		}),
																		l.jsx("span", {
																			className: "text-xs font-mono",
																			children: d.user || "anon",
																		}),
																	],
																}),
															}),
															l.jsx("td", {
																children: l.jsxs("details", {
																	className: "text-xs",
																	children: [
																		l.jsx("summary", {
																			className:
																				"cursor-pointer font-mono text-primary",
																			children: d.action,
																		}),
																		d.details &&
																			Object.keys(d.details).length > 0 &&
																			l.jsx("pre", {
																				className:
																					"text-xs bg-base-200 rounded p-2 mt-1 max-h-40 overflow-auto",
																				children: JSON.stringify(
																					d.details,
																					null,
																					2,
																				),
																			}),
																		d.errorMsg &&
																			l.jsx("p", {
																				className: "text-error text-xs mt-1",
																				children: d.errorMsg,
																			}),
																	],
																}),
															}),
															l.jsx("td", {
																className: "hidden sm:table-cell",
																children: l.jsx("span", {
																	className: "badge badge-xs badge-ghost",
																	children: d.category,
																}),
															}),
															l.jsx("td", {
																children: l.jsx("span", {
																	className: `badge badge-xs ${_0(d.result)}`,
																	children: d.result,
																}),
															}),
															l.jsx("td", {
																className: "hidden md:table-cell",
																children: l.jsx("code", {
																	className: "text-xs",
																	children: d.method || "",
																}),
															}),
															l.jsx("td", {
																className:
																	"hidden lg:table-cell text-xs text-base-content/60 max-w-[200px] truncate",
																title: d.url,
																children: d.url || "",
															}),
															l.jsx("td", {
																className: "hidden md:table-cell",
																children: l.jsx("code", {
																	className: `text-xs ${A0(d.statusCode)}`,
																	children: d.statusCode || "",
																}),
															}),
															l.jsx("td", {
																className:
																	"hidden lg:table-cell text-xs text-base-content/50 font-mono",
																children: d.ip || "",
															}),
															l.jsx("td", {
																className:
																	"hidden lg:table-cell text-xs text-base-content/50",
																children: d.duration ? `${d.duration}ms` : "",
															}),
														],
													},
													d._id,
												),
											),
										],
									}),
								],
							}),
						}),
						n > 1 &&
							l.jsx("div", {
								className:
									"flex justify-center gap-2 p-4 border-t border-base-200 flex-wrap",
								children: Array.from({ length: n }, (d, p) => p + 1).map((d) =>
									l.jsx(
										"button",
										{
											className: `btn btn-xs ${c === d ? "btn-primary" : "btn-ghost"}`,
											onClick: () => N(d, o),
											children: d,
										},
										d,
									),
								),
							}),
					],
				}),
			}),
		],
	});
}
function D0() {
	const [e, t] = f.useState("system");
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8",
			children: [
				l.jsxs("div", {
					className:
						"mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4",
					children: [
						l.jsxs("div", {
							children: [
								l.jsxs("h1", {
									className: "text-3xl font-bold flex items-center gap-3",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-scroll text-primary",
										}),
										"Logs",
									],
								}),
								l.jsx("p", {
									className: "text-base-content/60 mt-1",
									children: "System events and the user-action audit trail",
								}),
							],
						}),
						l.jsxs("div", {
							role: "tablist",
							className: "tabs tabs-boxed w-fit",
							children: [
								l.jsxs("a", {
									role: "tab",
									className: `tab gap-2 ${e === "system" ? "tab-active" : ""}`,
									onClick: () => t("system"),
									children: [
										l.jsx("i", { className: "fa-solid fa-server" }),
										" System",
									],
								}),
								l.jsxs("a", {
									role: "tab",
									className: `tab gap-2 ${e === "audit" ? "tab-active" : ""}`,
									onClick: () => t("audit"),
									children: [
										l.jsx("i", { className: "fa-solid fa-clipboard-list" }),
										" Audit",
									],
								}),
							],
						}),
					],
				}),
				e === "system" ? l.jsx(R0, {}) : l.jsx(O0, {}),
			],
		}),
	});
}
function Ln({ label: e, value: t, onChange: a, minLength: s, placeholder: n }) {
	const [i, c] = f.useState(!1);
	return l.jsxs("div", {
		className: "form-control mt-4",
		children: [
			l.jsx("label", {
				className: "label",
				children: l.jsxs("span", {
					className: "label-text flex items-center gap-2",
					children: [
						l.jsx("i", { className: "fa-solid fa-lock text-base-content/50" }),
						e,
					],
				}),
			}),
			l.jsxs("div", {
				className: "relative",
				children: [
					l.jsx("input", {
						type: i ? "text" : "password",
						className: "input input-bordered w-full pr-10",
						value: t,
						onChange: (r) => a(r.target.value),
						minLength: s,
						placeholder: n,
						required: !0,
					}),
					l.jsx("button", {
						type: "button",
						className:
							"absolute right-3 top-1/2 -translate-y-1/2 text-base-content/50 hover:text-primary",
						onClick: () => c(!i),
						"aria-label": i ? "Hide password" : "Show password",
						children: l.jsx("i", {
							className: `fa-regular ${i ? "fa-eye-slash" : "fa-eye"}`,
						}),
					}),
				],
			}),
			s &&
				l.jsx("label", {
					className: "label",
					children: l.jsxs("span", {
						className: "label-text-alt text-base-content/50",
						children: ["Minimum ", s, " characters"],
					}),
				}),
		],
	});
}
function Rf({ result: e }) {
	return e
		? l.jsxs("div", {
				className: `alert mt-4 animate-fade-in-up ${e.success ? "alert-success" : "alert-error"}`,
				children: [
					l.jsx("i", {
						className: `fa-solid ${e.success ? "fa-circle-check" : "fa-circle-xmark"}`,
					}),
					l.jsx("span", { children: e.message }),
				],
			})
		: null;
}
function mr({ icon: e, label: t, value: a, mono: s }) {
	return l.jsxs("div", {
		className: "flex items-center gap-3 p-2 bg-base-200/30 rounded-lg",
		children: [
			l.jsx("i", { className: `fa-solid ${e} text-primary w-5` }),
			l.jsx("span", { className: "text-base-content/70", children: t }),
			l.jsx("span", {
				className: `font-medium ml-auto text-right break-all ${s ? "font-mono" : ""}`,
				children: a,
			}),
		],
	});
}
const M0 = [
	{
		label: "Version",
		icon: "fa-solid fa-code-branch text-primary",
		value: "1.0.0",
	},
	{
		label: "Baileys",
		icon: "fa-brands fa-whatsapp text-success",
		value: "v7.x",
	},
	{
		label: "Framework",
		icon: "fa-brands fa-node-js text-lime-500",
		value: "Express",
	},
	{
		label: "Database",
		icon: "fa-solid fa-database text-info",
		value: "MongoDB",
	},
];
function z0() {
	return l.jsx("section", {
		className: "card bg-base-100 shadow-xl card-hover animate-fade-in-up",
		children: l.jsxs("div", {
			className: "card-body",
			children: [
				l.jsxs("h2", {
					className: "card-title gap-2",
					children: [
						l.jsx("i", { className: "fa-solid fa-circle-info text-primary" }),
						"About WhatsApp Scheduler",
					],
				}),
				l.jsx("p", {
					className: "text-base-content/70 mt-4",
					children:
						"WhatsApp Scheduler is a production-ready messaging system built with Baileys v7. It provides a secure admin panel for managing WhatsApp sessions and scheduling messages.",
				}),
				l.jsx("div", {
					className: "grid grid-cols-2 md:grid-cols-4 gap-4 mt-6",
					children: M0.map((e) =>
						l.jsxs(
							"div",
							{
								className: "stat bg-base-200/50 rounded-lg p-4",
								children: [
									l.jsx("div", {
										className: "stat-title text-xs",
										children: e.label,
									}),
									l.jsxs("div", {
										className: "stat-value text-lg flex items-center gap-2",
										children: [l.jsx("i", { className: e.icon }), e.value],
									}),
								],
							},
							e.label,
						),
					),
				}),
				l.jsx("p", {
					className: "text-sm text-base-content/60 mt-4 text-center",
					children:
						"🔒 This system is self-hosted. Your WhatsApp session and data never leave your server.",
				}),
			],
		}),
	});
}
function U0() {
	var H;
	const e = f.useRef(null),
		[t, a] = f.useState({ username: "" }),
		[s, n] = f.useState({}),
		[i, c] = f.useState(""),
		[r, o] = f.useState(""),
		[u, h] = f.useState(""),
		[m, x] = f.useState(null),
		[g, N] = f.useState(!1),
		[E, j] = f.useState(""),
		[d, p] = f.useState(""),
		[b, v] = f.useState(null),
		[R, T] = f.useState(!1);
	f.useEffect(() => {
		Z("/settings")
			.then((w) => w.json())
			.then((w) => {
				if (!w.success) throw new Error(w.error);
				a(w.data.user), n(w.data.securityStatus);
			})
			.catch((w) => x({ success: !1, message: w.message }));
	}, []);
	async function D(w) {
		if ((w.preventDefault(), r !== u)) {
			x({ success: !1, message: "Passwords do not match" });
			return;
		}
		if (r.length < 8) {
			x({ success: !1, message: "Password must be at least 8 characters" });
			return;
		}
		N(!0);
		try {
			const q = await (
				await Z("/auth/change-password", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ currentPassword: i, newPassword: r }),
				})
			).json();
			x({ success: q.success, message: q.success ? q.message : q.error }),
				q.success &&
					(c(""),
					o(""),
					h(""),
					window.setTimeout(() => {
						window.location.href = "/auth/login";
					}, 2e3));
		} catch {
			x({ success: !1, message: "An error occurred" });
		} finally {
			N(!1);
		}
	}
	async function L(w) {
		if ((w.preventDefault(), E.length < 3)) {
			v({ success: !1, message: "Username must be at least 3 characters" });
			return;
		}
		T(!0);
		try {
			const q = await (
				await Z("/auth/change-username", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ newUsername: E, currentPassword: d }),
				})
			).json();
			v({ success: q.success, message: q.success ? q.message : q.error }),
				q.success &&
					window.setTimeout(() => {
						window.location.href = "/auth/login";
					}, 2e3);
		} catch {
			v({ success: !1, message: "An error occurred" });
		} finally {
			T(!1);
		}
	}
	const S = s.passwordChangedAt
			? Math.floor((Date.now() - new Date(s.passwordChangedAt)) / 864e5)
			: null,
		z =
			S === null
				? "Never"
				: S === 0
					? "Today"
					: S === 1
						? "Yesterday"
						: `${S} days ago`;
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8",
			children: [
				l.jsxs("div", {
					className: "mb-8",
					children: [
						l.jsxs("h1", {
							className: "text-3xl font-bold flex items-center gap-3",
							children: [
								l.jsx("i", { className: "fa-solid fa-gear text-primary" }),
								"Settings",
							],
						}),
						l.jsx("p", {
							className: "text-base-content/60 mt-1",
							children: "Manage your account and preferences",
						}),
					],
				}),
				l.jsxs("div", {
					className: "flex flex-col gap-8",
					children: [
						l.jsx("section", {
							className:
								"card bg-base-100 shadow-xl card-hover animate-fade-in-up",
							children: l.jsxs("div", {
								className: "card-body lg:grid lg:grid-cols-2 gap-8",
								children: [
									l.jsxs("div", {
										children: [
											l.jsxs("h2", {
												className: "card-title gap-2 mb-2",
												children: [
													l.jsx("i", {
														className: "fa-solid fa-user-circle text-info",
													}),
													"Account Information",
												],
											}),
											l.jsxs("div", {
												className:
													"flex items-center gap-4 p-4 bg-base-200/50 rounded-lg",
												children: [
													l.jsx("div", {
														className: "avatar placeholder",
														children: l.jsx("div", {
															className:
																"bg-primary flex items-center justify-center text-primary-content rounded-full w-12",
															children: l.jsx("span", {
																className: "text-xl",
																children:
																	(H = t.username) == null
																		? void 0
																		: H.charAt(0).toUpperCase(),
															}),
														}),
													}),
													l.jsxs("div", {
														className: "flex-1 min-w-0",
														children: [
															l.jsxs("p", {
																className:
																	"font-semibold flex items-center gap-2",
																children: [
																	l.jsx("span", {
																		className: "truncate",
																		children: t.username,
																	}),
																	l.jsx("button", {
																		className:
																			"btn btn-xs btn-ghost btn-circle text-primary shrink-0",
																		title: "Change Username",
																		onClick: () => {
																			var w;
																			j(""),
																				p(""),
																				v(null),
																				(w = e.current) == null ||
																					w.showModal();
																		},
																		children: l.jsx("i", {
																			className: "fa-solid fa-pen",
																		}),
																	}),
																],
															}),
															l.jsx("p", {
																className: "text-sm text-base-content/60",
																children: "Administrator",
															}),
														],
													}),
												],
											}),
											l.jsxs("div", {
												className: "mt-6",
												children: [
													l.jsxs("h3", {
														className:
															"font-semibold flex items-center gap-2 mb-3",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-shield-halved text-success",
															}),
															"Security Status",
														],
													}),
													l.jsxs("div", {
														className: "space-y-3 text-sm",
														children: [
															l.jsx(mr, {
																icon: "fa-clock",
																label: "Last login:",
																value: s.lastLogin
																	? new Date(s.lastLogin).toLocaleString()
																	: "Never",
															}),
															l.jsx(mr, {
																icon: "fa-globe",
																label: "Last login IP:",
																value: s.lastLoginIp || "N/A",
																mono: !0,
															}),
															l.jsx(mr, {
																icon: "fa-key",
																label: "Password changed:",
																value: z,
															}),
															l.jsxs("div", {
																className:
																	"flex items-center gap-3 p-2 bg-base-200/30 rounded-lg",
																children: [
																	l.jsx("i", {
																		className:
																			"fa-solid fa-desktop text-success w-5",
																	}),
																	l.jsx("span", {
																		className: "text-base-content/70",
																		children: "Active sessions:",
																	}),
																	l.jsx("span", {
																		className:
																			"badge badge-success badge-sm ml-auto",
																		children: s.activeSessions || 0,
																	}),
																],
															}),
														],
													}),
												],
											}),
										],
									}),
									l.jsxs("div", {
										children: [
											l.jsxs("h2", {
												className: "card-title gap-2",
												children: [
													l.jsx("i", {
														className: "fa-solid fa-key text-warning",
													}),
													"Change Password",
												],
											}),
											l.jsxs("form", {
												className: "mt-4",
												onSubmit: D,
												children: [
													l.jsx(Ln, {
														label: "Current Password",
														value: i,
														onChange: c,
													}),
													l.jsx(Ln, {
														label: "New Password",
														value: r,
														onChange: o,
														minLength: 8,
													}),
													l.jsx(Ln, {
														label: "Confirm New Password",
														value: u,
														onChange: h,
													}),
													l.jsx("div", {
														className: "form-control mt-6",
														children: l.jsx("button", {
															type: "submit",
															className: "btn btn-primary gap-2",
															disabled: g,
															children: g
																? l.jsx("span", {
																		className: "loading loading-spinner",
																	})
																: l.jsxs(l.Fragment, {
																		children: [
																			l.jsx("i", {
																				className: "fa-solid fa-check",
																			}),
																			"Change Password",
																		],
																	}),
														}),
													}),
												],
											}),
											l.jsx(Rf, { result: m }),
										],
									}),
								],
							}),
						}),
						l.jsx(z0, {}),
					],
				}),
				l.jsxs("dialog", {
					ref: e,
					className: "modal modal-bottom sm:modal-middle",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-user-pen text-primary",
										}),
										"Change Username",
									],
								}),
								l.jsx("p", {
									className: "py-4 text-sm text-base-content/70",
									children:
										"Enter your new username and confirm with your password. You will need to login again after changing.",
								}),
								l.jsxs("form", {
									onSubmit: L,
									children: [
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsx("span", {
														className: "label-text",
														children: "New Username",
													}),
												}),
												l.jsx("input", {
													type: "text",
													className: "input input-bordered w-full",
													value: E,
													onChange: (w) => j(w.target.value),
													minLength: "3",
													required: !0,
												}),
											],
										}),
										l.jsx(Ln, {
											label: "Current Password",
											value: d,
											onChange: p,
											placeholder: "Confirm with password",
										}),
										l.jsx(Rf, { result: b }),
										l.jsxs("div", {
											className: "modal-action",
											children: [
												l.jsx("button", {
													type: "button",
													className: "btn",
													onClick: () => {
														var w;
														return (w = e.current) == null ? void 0 : w.close();
													},
													children: "Cancel",
												}),
												l.jsxs("button", {
													type: "submit",
													className: "btn btn-primary",
													disabled: R,
													children: [
														R &&
															l.jsx("span", {
																className: "loading loading-spinner loading-xs",
															}),
														"Save Changes",
													],
												}),
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
			],
		}),
	});
}
const L0 = { label: "fa-tag", local_group: "fa-folder-open", manual: "fa-pen" },
	k0 = {
		draft: "badge-ghost",
		queued: "badge-warning",
		running: "badge-warning badge-outline",
		done: "badge-success",
		failed: "badge-error",
	},
	Of = {
		name: "",
		text: "",
		delayMinSeconds: 3,
		delayMaxSeconds: 8,
		scheduledStartTime: "",
		recipients: [],
	};
function B0() {
	const e = f.useRef(null),
		[t, a] = f.useState({
			campaigns: [],
			total: 0,
			waGroups: [],
			waContacts: [],
		}),
		[s, n] = f.useState({}),
		[i, c] = f.useState(null),
		[r, o] = f.useState("groups"),
		[u, h] = f.useState(""),
		[m, x] = f.useState(""),
		[g, N] = f.useState(Of),
		[E, j] = f.useState(null),
		[d, p] = f.useState(!1);
	async function b() {
		try {
			const w = await kt("/campaign");
			a({
				campaigns: w.campaigns || [],
				total: w.total || 0,
				waGroups: w.waGroups || [],
				waContacts: w.waContacts || [],
			}),
				c(null);
		} catch (w) {
			c(w.message);
		}
	}
	f.useEffect(() => {
		b();
		const w = (Y) => {
			n((q) => ({ ...q, [Y.campaignId]: Y })),
				a((q) => ({
					...q,
					campaigns: q.campaigns.map((Q) =>
						Q._id === Y.campaignId
							? {
									...Q,
									status: Y.isDone ? "done" : "running",
									sentCount: Y.sentCount,
									failedCount: Y.failedCount,
								}
							: Q,
					),
				}));
		};
		return (
			Ve.connect(),
			Ve.on("wa:campaign:progress", w),
			() => Ve.off("wa:campaign:progress", w)
		);
	}, []);
	const v = (w) => g.recipients.some((Y) => Y.jid === w);
	function R(w, Y) {
		N((q) => ({
			...q,
			recipients: q.recipients.some((Q) => Q.jid === w)
				? q.recipients.filter((Q) => Q.jid !== w)
				: [...q.recipients, { jid: w, name: Y }],
		}));
	}
	async function T(w, Y = !1) {
		const Q = await (
			await Z(`/campaign/${w}/queue`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ bypassWorkingHours: Y }),
			})
		).json();
		if (!Q.success && Q.code === "OUTSIDE_WORKING_HOURS")
			return j({ id: w, ...Q.details, error: Q.error }), !1;
		if (!Q.success) throw new Error(Q.error);
		return j(null), await b(), !0;
	}
	async function D(w = !1) {
		var Y;
		if (!g.name || g.recipients.length === 0) {
			c(g.name ? "Add at least one recipient" : "Campaign name is required");
			return;
		}
		p(!0);
		try {
			const Q = await (
				await Z("/campaign", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						...g,
						messageType: "text",
						recipientJids: JSON.stringify(g.recipients),
					}),
				})
			).json();
			if (!Q.success) throw new Error(Q.error);
			(await T(Q.data.campaignId, w)) &&
				((Y = e.current) == null || Y.close(), await b());
		} catch (q) {
			c(q.message);
		} finally {
			p(!1);
		}
	}
	async function L(w) {
		if (window.confirm("Delete this campaign? This cannot be undone."))
			try {
				const q = await (
					await Z(`/campaign/${w}`, { method: "DELETE" })
				).json();
				if (!q.success) throw new Error(q.error);
				await b();
			} catch (Y) {
				c(Y.message);
			}
	}
	function S() {
		var w;
		N(Of), j(null), c(null), (w = e.current) == null || w.showModal();
	}
	const z = (r === "groups" ? t.waGroups : t.waContacts).filter(
			(w) =>
				!u ||
				`${w.name || w.subject || ""} ${w.phone_number || ""}`
					.toLowerCase()
					.includes(u.toLowerCase()),
		),
		H = [
			{ label: "Total", value: t.total, icon: "fa-list-check", color: "" },
			{
				label: "Queued",
				value: t.campaigns.filter((w) =>
					["queued", "running"].includes(w.status),
				).length,
				icon: "fa-clock",
				color: "text-warning",
			},
			{
				label: "Done",
				value: t.campaigns.filter((w) => w.status === "done").length,
				icon: "fa-check-circle",
				color: "text-success",
			},
			{
				label: "Failed",
				value: t.campaigns.filter((w) => w.status === "failed").length,
				icon: "fa-circle-xmark",
				color: "text-error",
			},
		];
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8 max-w-7xl",
			children: [
				l.jsxs("header", {
					className:
						"flex flex-col md:flex-row justify-between md:items-center mb-8 gap-4",
					children: [
						l.jsxs("div", {
							children: [
								l.jsxs("h1", {
									className:
										"text-3xl font-bold tracking-tight flex items-center gap-3",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-bullhorn text-primary",
										}),
										"Campaigns",
									],
								}),
								l.jsx("p", {
									className: "text-base-content/60 mt-1",
									children:
										"Bulk WhatsApp broadcasts with smart delivery controls.",
								}),
							],
						}),
						l.jsxs("button", {
							className: "btn btn-primary gap-2 w-full md:w-auto",
							onClick: S,
							children: [
								l.jsx("i", { className: "fa-solid fa-plus" }),
								"New Campaign",
							],
						}),
					],
				}),
				i &&
					l.jsxs("div", {
						className: "alert alert-error mb-6",
						children: [
							l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
							l.jsx("span", { children: i }),
							l.jsx("button", {
								className: "btn btn-sm btn-ghost",
								onClick: () => c(null),
								children: l.jsx("i", { className: "fa-solid fa-xmark" }),
							}),
						],
					}),
				l.jsx("div", {
					className: "grid grid-cols-2 md:grid-cols-4 gap-4 mb-8",
					children: H.map((w) =>
						l.jsxs(
							"div",
							{
								className:
									"stat bg-base-100 rounded-xl border border-base-200 shadow-sm",
								children: [
									l.jsx("div", {
										className: `stat-figure ${w.color || "text-primary"}`,
										children: l.jsx("i", {
											className: `fa-solid ${w.icon} text-2xl`,
										}),
									}),
									l.jsx("div", {
										className: "stat-title text-xs",
										children: w.label,
									}),
									l.jsx("div", {
										className: `stat-value text-2xl ${w.color}`,
										children: w.value,
									}),
								],
							},
							w.label,
						),
					),
				}),
				l.jsx("div", {
					className: "card bg-base-100 shadow-xl border border-base-200",
					children: l.jsx("div", {
						className: "card-body p-0",
						children: l.jsx("div", {
							className: "overflow-x-auto",
							children: l.jsxs("table", {
								className: "table table-zebra",
								children: [
									l.jsx("thead", {
										children: l.jsxs("tr", {
											children: [
												l.jsx("th", { children: "Campaign" }),
												l.jsx("th", { children: "Recipients" }),
												l.jsx("th", {
													className: "hidden md:table-cell",
													children: "Progress",
												}),
												l.jsx("th", { children: "Status" }),
												l.jsx("th", {
													className: "hidden lg:table-cell",
													children: "Created",
												}),
												l.jsx("th", { children: "Actions" }),
											],
										}),
									}),
									l.jsxs("tbody", {
										children: [
											t.campaigns.length === 0 &&
												l.jsx("tr", {
													children: l.jsxs("td", {
														colSpan: "6",
														className: "text-center py-12 text-base-content/50",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-inbox text-4xl mb-3 block",
															}),
															"No campaigns yet. Create your first one!",
														],
													}),
												}),
											t.campaigns.map((w) => {
												var q;
												const Y =
													((q = s[w._id]) == null ? void 0 : q.progress) ??
													(w.status === "done" ? 100 : 0);
												return l.jsxs(
													"tr",
													{
														className: "hover",
														children: [
															l.jsx("td", {
																children: l.jsxs("div", {
																	className: "flex items-center gap-2",
																	children: [
																		l.jsx("div", {
																			className:
																				"w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm shrink-0",
																			children: l.jsx("i", {
																				className: `fa-solid ${L0[w.source] || "fa-bullhorn"}`,
																			}),
																		}),
																		l.jsxs("div", {
																			className: "min-w-0",
																			children: [
																				l.jsx("div", {
																					className:
																						"font-semibold text-sm truncate",
																					children: w.name,
																				}),
																				l.jsx("div", {
																					className:
																						"text-xs text-base-content/50",
																					children: w.messageType,
																				}),
																			],
																		}),
																	],
																}),
															}),
															l.jsxs("td", {
																className:
																	"font-mono text-sm whitespace-nowrap",
																children: [
																	l.jsx("span", {
																		className: "text-success",
																		children: w.sentCount || 0,
																	}),
																	" / ",
																	w.totalRecipients || 0,
																	w.failedCount > 0 &&
																		l.jsxs("span", {
																			className: "text-error ml-1",
																			children: [
																				"(",
																				w.failedCount,
																				" failed)",
																			],
																		}),
																],
															}),
															l.jsx("td", {
																className: "hidden md:table-cell min-w-[150px]",
																children: l.jsxs("div", {
																	className: "flex items-center gap-2",
																	children: [
																		l.jsx("progress", {
																			className: `progress w-full ${Y >= 100 ? "progress-success" : w.status === "failed" ? "progress-error" : "progress-warning"}`,
																			value: Y,
																			max: "100",
																		}),
																		l.jsxs("span", {
																			className: "text-xs",
																			children: [Y, "%"],
																		}),
																	],
																}),
															}),
															l.jsx("td", {
																children: l.jsx("span", {
																	className: `badge badge-sm ${k0[w.status] || "badge-ghost"}`,
																	children: w.status,
																}),
															}),
															l.jsx("td", {
																className:
																	"hidden lg:table-cell text-xs text-base-content/50",
																children:
																	w.createdAt &&
																	new Date(w.createdAt).toLocaleString(),
															}),
															l.jsx("td", {
																children: l.jsxs("div", {
																	className: "flex gap-1",
																	children: [
																		w.status === "draft" &&
																			l.jsxs("button", {
																				className:
																					"btn btn-xs btn-success gap-1",
																				onClick: () =>
																					T(w._id).catch((Q) => c(Q.message)),
																				children: [
																					l.jsx("i", {
																						className: "fa-solid fa-play",
																					}),
																					"Queue",
																				],
																			}),
																		["draft", "done", "failed"].includes(
																			w.status,
																		) &&
																			l.jsx("button", {
																				className:
																					"btn btn-xs btn-ghost text-error",
																				onClick: () => L(w._id),
																				children: l.jsx("i", {
																					className: "fa-solid fa-trash",
																				}),
																			}),
																	],
																}),
															}),
														],
													},
													w._id,
												);
											}),
										],
									}),
								],
							}),
						}),
					}),
				}),
				l.jsxs("dialog", {
					ref: e,
					className: "modal modal-bottom sm:modal-middle",
					children: [
						l.jsxs("div", {
							className: "modal-box max-w-3xl",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-xl mb-6 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-plus-circle text-primary",
										}),
										"New Campaign",
									],
								}),
								l.jsxs("div", {
									className: "space-y-4",
									children: [
										l.jsx("input", {
											className: "input input-bordered w-full",
											placeholder: "Campaign Name",
											value: g.name,
											onChange: (w) => N({ ...g, name: w.target.value }),
										}),
										l.jsxs("div", {
											children: [
												l.jsxs("label", {
													className: "label",
													children: [
														l.jsx("span", {
															className: "label-text font-medium",
															children: "Recipients *",
														}),
														l.jsxs("span", {
															className: "label-text-alt",
															children: [g.recipients.length, " selected"],
														}),
													],
												}),
												l.jsx("input", {
													className: "input input-bordered input-sm w-full",
													placeholder: "Search contacts, groups...",
													value: u,
													onChange: (w) => h(w.target.value),
												}),
											],
										}),
										l.jsxs("div", {
											className: "tabs tabs-boxed bg-base-200",
											children: [
												l.jsx("button", {
													type: "button",
													className: `tab tab-sm ${r === "groups" ? "tab-active" : ""}`,
													onClick: () => o("groups"),
													children: "Groups",
												}),
												l.jsx("button", {
													type: "button",
													className: `tab tab-sm ${r === "contacts" ? "tab-active" : ""}`,
													onClick: () => o("contacts"),
													children: "Contacts",
												}),
												l.jsx("button", {
													type: "button",
													className: `tab tab-sm ${r === "custom" ? "tab-active" : ""}`,
													onClick: () => o("custom"),
													children: "Custom Numbers",
												}),
											],
										}),
										r === "custom"
											? l.jsxs("div", {
													className: "flex gap-2",
													children: [
														l.jsx("input", {
															className: "input input-bordered flex-1",
															value: m,
															placeholder: "+201000000000",
															onChange: (w) => x(w.target.value),
														}),
														l.jsx("button", {
															type: "button",
															className: "btn btn-outline btn-sm",
															onClick: () => {
																m && !v(m) && R(m, m), x("");
															},
															children: "Add",
														}),
													],
												})
											: l.jsxs("div", {
													className:
														"max-h-40 overflow-y-auto border border-base-200 rounded-lg divide-y",
													children: [
														z.length === 0 &&
															l.jsx("p", {
																className:
																	"p-3 text-sm text-base-content/50 text-center",
																children: u
																	? "No matches"
																	: "Nothing available — connect WhatsApp first",
															}),
														z.map((w) =>
															l.jsxs(
																"label",
																{
																	className:
																		"flex items-center gap-3 p-2 hover:bg-base-200 cursor-pointer",
																	children: [
																		l.jsx("input", {
																			type: "checkbox",
																			className:
																				"checkbox checkbox-sm checkbox-primary",
																			checked: v(w.jid),
																			onChange: () =>
																				R(
																					w.jid,
																					w.name || w.subject || w.phone_number,
																				),
																		}),
																		l.jsx("span", {
																			className: "text-sm",
																			children:
																				w.name || w.subject || w.phone_number,
																		}),
																	],
																},
																w.jid,
															),
														),
													],
												}),
										g.recipients.length > 0 &&
											l.jsx("div", {
												className: "flex flex-wrap gap-1",
												children: g.recipients.map((w) =>
													l.jsxs(
														"div",
														{
															className: "badge badge-primary gap-1",
															children: [
																w.name || w.jid,
																l.jsx("button", {
																	type: "button",
																	onClick: () => R(w.jid),
																	children: l.jsx("i", {
																		className: "fa-solid fa-xmark text-xs",
																	}),
																}),
															],
														},
														w.jid,
													),
												),
											}),
										l.jsx("textarea", {
											className: "textarea textarea-bordered h-24 w-full",
											placeholder: "Type your message...",
											value: g.text,
											onChange: (w) => N({ ...g, text: w.target.value }),
										}),
										l.jsxs("div", {
											className: "grid grid-cols-2 gap-4",
											children: [
												l.jsxs("div", {
													className: "form-control",
													children: [
														l.jsx("label", {
															className: "label py-0",
															children: l.jsx("span", {
																className: "label-text text-xs",
																children: "Min delay (s)",
															}),
														}),
														l.jsx("input", {
															type: "number",
															min: "0",
															className: "input input-bordered",
															value: g.delayMinSeconds,
															onChange: (w) =>
																N({ ...g, delayMinSeconds: +w.target.value }),
														}),
													],
												}),
												l.jsxs("div", {
													className: "form-control",
													children: [
														l.jsx("label", {
															className: "label py-0",
															children: l.jsx("span", {
																className: "label-text text-xs",
																children: "Max delay (s)",
															}),
														}),
														l.jsx("input", {
															type: "number",
															min: "0",
															className: "input input-bordered",
															value: g.delayMaxSeconds,
															onChange: (w) =>
																N({ ...g, delayMaxSeconds: +w.target.value }),
														}),
													],
												}),
											],
										}),
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label py-0",
													children: l.jsx("span", {
														className: "label-text text-xs",
														children: "Scheduled start (optional)",
													}),
												}),
												l.jsx("input", {
													type: "datetime-local",
													className: "input input-bordered w-full",
													value: g.scheduledStartTime,
													onChange: (w) =>
														N({ ...g, scheduledStartTime: w.target.value }),
												}),
											],
										}),
										E &&
											l.jsxs("div", {
												className:
													"alert alert-warning flex-col sm:flex-row items-start sm:items-center",
												children: [
													l.jsxs("div", {
														className: "flex-1",
														children: [
															l.jsx("b", { children: "Outside Working Hours" }),
															l.jsx("p", {
																className: "text-sm",
																children: E.error,
															}),
														],
													}),
													l.jsxs("div", {
														className: "flex gap-2",
														children: [
															l.jsx("button", {
																type: "button",
																className: "btn btn-sm",
																onClick: () => D(!1),
																children: "Auto-Adjust",
															}),
															l.jsx("button", {
																type: "button",
																className: "btn btn-sm btn-warning",
																onClick: () => D(!0),
																children: "Send Anyway",
															}),
														],
													}),
												],
											}),
									],
								}),
								l.jsxs("div", {
									className: "modal-action",
									children: [
										l.jsx("button", {
											type: "button",
											className: "btn btn-ghost",
											onClick: () => {
												var w;
												return (w = e.current) == null ? void 0 : w.close();
											},
											children: "Cancel",
										}),
										l.jsxs("button", {
											type: "button",
											className: "btn btn-primary",
											disabled: d,
											onClick: () => D(),
											children: [
												d &&
													l.jsx("span", {
														className: "loading loading-spinner loading-xs",
													}),
												"Create Campaign",
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
			],
		}),
	});
}
const hr = {
		name: "",
		text: "",
		messageType: "text",
		caption: "",
		category: "general",
	},
	q0 = ["text", "image", "video", "document"];
function H0() {
	var U;
	const e = f.useRef(null),
		t = f.useRef(null),
		a = f.useRef(null),
		s = ac(),
		[n, i] = f.useState([]),
		[c, r] = f.useState(hr),
		[o, u] = f.useState(null),
		[h, m] = f.useState({}),
		[x, g] = f.useState(""),
		[N, E] = f.useState(null),
		[j, d] = f.useState(3),
		[p, b] = f.useState(8),
		[v, R] = f.useState(null),
		[T, D] = f.useState(!1);
	async function L() {
		try {
			const _ = await kt("/templates");
			i(_.templates || []), R(null);
		} catch (_) {
			R(_.message);
		}
	}
	f.useEffect(() => {
		L();
	}, []);
	const S = [
		...new Set(
			(c.text.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) || []).map((_) =>
				_.slice(2, -2),
			),
		),
	];
	async function z(_) {
		var k;
		_.preventDefault(), D(!0);
		try {
			const M = await (
				await Z("/templates", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						...c,
						variables: S.map((K) => ({ name: K, label: K })),
					}),
				})
			).json();
			if (!M.success) throw new Error(M.error);
			(k = e.current) == null || k.close(), r(hr), await L();
		} catch (V) {
			R(V.message);
		} finally {
			D(!1);
		}
	}
	async function H() {
		try {
			const k = await (
				await Z(`/templates/${o._id}/preview`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ variables: h }),
				})
			).json();
			if (!k.success) throw new Error(k.error);
			g(k.data.preview);
		} catch (_) {
			R(_.message);
		}
	}
	async function w(_) {
		if (window.confirm("Delete this template?"))
			try {
				const V = await (
					await Z(`/templates/${_}`, { method: "DELETE" })
				).json();
				if (!V.success) throw new Error(V.error);
				i((M) => M.filter((K) => K._id !== _));
			} catch (k) {
				R(k.message);
			}
	}
	async function Y(_) {
		var k;
		if ((_.preventDefault(), !N)) {
			R("Please select an Excel file");
			return;
		}
		D(!0);
		try {
			const V = new FormData();
			V.append("excel", N),
				V.append("delayMinSeconds", j),
				V.append("delayMaxSeconds", p);
			const K = await (
				await Z(`/templates/${o._id}/bulk-send`, { method: "POST", body: V })
			).json();
			if (!K.success) throw new Error(K.error);
			(k = a.current) == null || k.close(), s("/campaign");
		} catch (V) {
			R(V.message);
		} finally {
			D(!1);
		}
	}
	function q(_) {
		var k;
		u(_), g(_.text || ""), m({}), (k = t.current) == null || k.showModal();
	}
	function Q(_) {
		var k;
		u(_), E(null), (k = a.current) == null || k.showModal();
	}
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8 max-w-6xl",
			children: [
				l.jsxs("div", {
					className:
						"flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 gap-4",
					children: [
						l.jsxs("div", {
							children: [
								l.jsxs("h1", {
									className: "text-3xl font-bold flex items-center gap-3",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-file-lines text-primary",
										}),
										"Templates",
									],
								}),
								l.jsx("p", {
									className: "text-base-content/60 mt-1",
									children:
										"Reusable messages with dynamic variables and Excel bulk send.",
								}),
							],
						}),
						l.jsxs("button", {
							className: "btn btn-primary gap-2 w-full sm:w-auto",
							onClick: () => {
								var _;
								r(hr), R(null), (_ = e.current) == null || _.showModal();
							},
							children: [
								l.jsx("i", { className: "fa-solid fa-plus" }),
								"New Template",
							],
						}),
					],
				}),
				v &&
					l.jsxs("div", {
						className: "alert alert-error mb-4",
						children: [
							l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
							l.jsx("span", { children: v }),
							l.jsx("button", {
								className: "btn btn-sm btn-ghost",
								onClick: () => R(null),
								children: l.jsx("i", { className: "fa-solid fa-xmark" }),
							}),
						],
					}),
				l.jsxs("div", {
					className:
						"grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8",
					children: [
						n.length === 0 &&
							l.jsxs("div", {
								className:
									"col-span-full text-center py-16 text-base-content/40",
								children: [
									l.jsx("i", {
										className:
											"fa-solid fa-file-circle-plus text-5xl mb-3 block",
									}),
									"No templates yet. Create your first one!",
								],
							}),
						n.map((_) =>
							l.jsx(
								"div",
								{
									className:
										"card bg-base-100 border border-base-200 shadow hover:shadow-md",
									children: l.jsxs("div", {
										className: "card-body p-4",
										children: [
											l.jsxs("div", {
												className: "flex justify-between gap-2",
												children: [
													l.jsx("h3", {
														className: "font-semibold text-sm truncate",
														children: _.name,
													}),
													l.jsx("span", {
														className: "badge badge-xs badge-ghost shrink-0",
														children: _.messageType || "text",
													}),
												],
											}),
											l.jsx("p", {
												className:
													"text-xs text-base-content/60 line-clamp-3 mt-1",
												children: _.text || "(no text)",
											}),
											l.jsx("div", {
												className: "flex flex-wrap gap-1 mt-2",
												children: (_.variables || []).map((k) =>
													l.jsx(
														"span",
														{
															className:
																"badge badge-xs badge-primary badge-outline",
															children: `{{ ${k.name} }}`,
														},
														k.name,
													),
												),
											}),
											l.jsxs("div", {
												className:
													"flex gap-1 mt-3 pt-3 border-t border-base-200",
												children: [
													l.jsxs("button", {
														className: "btn btn-xs btn-ghost gap-1",
														onClick: () => q(_),
														children: [
															l.jsx("i", { className: "fa-solid fa-eye" }),
															"Preview",
														],
													}),
													l.jsxs("button", {
														className: "btn btn-xs btn-success gap-1",
														onClick: () => Q(_),
														children: [
															l.jsx("i", {
																className: "fa-solid fa-paper-plane",
															}),
															"Bulk Send",
														],
													}),
													l.jsx("button", {
														className:
															"btn btn-xs btn-ghost text-error ml-auto",
														onClick: () => w(_._id),
														children: l.jsx("i", {
															className: "fa-solid fa-trash",
														}),
													}),
												],
											}),
										],
									}),
								},
								_._id,
							),
						),
					],
				}),
				l.jsxs("dialog", {
					ref: e,
					className: "modal modal-bottom sm:modal-middle",
					children: [
						l.jsx("div", {
							className: "modal-box",
							children: l.jsxs("form", {
								onSubmit: z,
								children: [
									l.jsx("h3", {
										className: "font-bold text-lg mb-4",
										children: "New Template",
									}),
									l.jsx("input", {
										className: "input input-bordered w-full mb-3",
										placeholder: "Name",
										value: c.name,
										onChange: (_) => r({ ...c, name: _.target.value }),
										required: !0,
									}),
									l.jsx("textarea", {
										className: "textarea textarea-bordered h-28 w-full",
										placeholder: "Message text — use {{name}} for variables",
										value: c.text,
										onChange: (_) => r({ ...c, text: _.target.value }),
									}),
									S.length > 0 &&
										l.jsxs("p", {
											className: "text-xs text-primary mt-1",
											children: [
												"Detected variables: ",
												S.map((_) => `{{ ${_} }}`).join(" "),
											],
										}),
									l.jsxs("div", {
										className: "grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3",
										children: [
											l.jsx("select", {
												className: "select select-bordered",
												value: c.messageType,
												onChange: (_) =>
													r({ ...c, messageType: _.target.value }),
												children: q0.map((_) =>
													l.jsx("option", { value: _, children: _ }, _),
												),
											}),
											l.jsx("input", {
												className: "input input-bordered",
												placeholder: "Category",
												value: c.category,
												onChange: (_) => r({ ...c, category: _.target.value }),
											}),
										],
									}),
									c.messageType !== "text" &&
										l.jsx("input", {
											className: "input input-bordered w-full mt-3",
											placeholder: "Caption",
											value: c.caption,
											onChange: (_) => r({ ...c, caption: _.target.value }),
										}),
									l.jsxs("div", {
										className: "modal-action",
										children: [
											l.jsx("button", {
												type: "button",
												className: "btn",
												onClick: () => {
													var _;
													return (_ = e.current) == null ? void 0 : _.close();
												},
												children: "Cancel",
											}),
											l.jsxs("button", {
												type: "submit",
												className: "btn btn-primary",
												disabled: T,
												children: [
													T &&
														l.jsx("span", {
															className: "loading loading-spinner loading-xs",
														}),
													"Create",
												],
											}),
										],
									}),
								],
							}),
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: t,
					className: "modal modal-bottom sm:modal-middle",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4",
									children: ["Preview: ", o == null ? void 0 : o.name],
								}),
								((o == null ? void 0 : o.variables) || []).map((_) =>
									l.jsx(
										"input",
										{
											className: "input input-bordered input-sm w-full mb-2",
											placeholder: _.label || _.name,
											value: h[_.name] || "",
											onChange: (k) =>
												m((V) => ({ ...V, [_.name]: k.target.value })),
										},
										_.name,
									),
								),
								((U = o == null ? void 0 : o.variables) == null
									? void 0
									: U.length) > 0 &&
									l.jsx("button", {
										type: "button",
										className: "btn btn-sm btn-outline",
										onClick: H,
										children: "Apply",
									}),
								l.jsx("div", {
									className:
										"bg-base-200 rounded-xl p-4 text-sm whitespace-pre-wrap min-h-[80px] mt-4",
									children: x,
								}),
								l.jsx("div", {
									className: "modal-action",
									children: l.jsx("button", {
										type: "button",
										className: "btn",
										onClick: () => {
											var _;
											return (_ = t.current) == null ? void 0 : _.close();
										},
										children: "Close",
									}),
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: a,
					className: "modal modal-bottom sm:modal-middle",
					children: [
						l.jsx("div", {
							className: "modal-box",
							children: l.jsxs("form", {
								onSubmit: Y,
								children: [
									l.jsxs("h3", {
										className: "font-bold text-lg mb-4",
										children: ["Bulk Send: ", o == null ? void 0 : o.name],
									}),
									l.jsxs("div", {
										className: "alert alert-info mb-4 text-sm",
										children: [
											l.jsx("i", { className: "fa-solid fa-circle-info" }),
											l.jsxs("span", {
												children: [
													"Upload an Excel file with a ",
													l.jsx("code", { children: "phone" }),
													" or ",
													l.jsx("code", { children: "phone_number" }),
													" column.",
												],
											}),
										],
									}),
									l.jsx("input", {
										type: "file",
										accept: ".xlsx,.xls,.csv",
										className: "file-input file-input-bordered w-full",
										onChange: (_) => E(_.target.files[0]),
										required: !0,
									}),
									l.jsxs("div", {
										className: "grid grid-cols-2 gap-3 my-3",
										children: [
											l.jsxs("div", {
												className: "form-control",
												children: [
													l.jsx("label", {
														className: "label py-0",
														children: l.jsx("span", {
															className: "label-text text-xs",
															children: "Min delay (s)",
														}),
													}),
													l.jsx("input", {
														type: "number",
														min: "0",
														className: "input input-bordered",
														value: j,
														onChange: (_) => d(_.target.value),
													}),
												],
											}),
											l.jsxs("div", {
												className: "form-control",
												children: [
													l.jsx("label", {
														className: "label py-0",
														children: l.jsx("span", {
															className: "label-text text-xs",
															children: "Max delay (s)",
														}),
													}),
													l.jsx("input", {
														type: "number",
														min: "0",
														className: "input input-bordered",
														value: p,
														onChange: (_) => b(_.target.value),
													}),
												],
											}),
										],
									}),
									l.jsxs("div", {
										className: "modal-action",
										children: [
											l.jsx("button", {
												type: "button",
												className: "btn",
												onClick: () => {
													var _;
													return (_ = a.current) == null ? void 0 : _.close();
												},
												children: "Cancel",
											}),
											l.jsxs("button", {
												type: "submit",
												className: "btn btn-success",
												disabled: T,
												children: [
													T &&
														l.jsx("span", {
															className: "loading loading-spinner loading-xs",
														}),
													"Send",
												],
											}),
										],
									}),
								],
							}),
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
			],
		}),
	});
}
const Y0 = {
	text: "fa-message",
	image: "fa-image",
	video: "fa-video",
	audio: "fa-music",
};
function G0({ scheduleAt: e }) {
	const t = new Date(e) - new Date();
	if (t <= 0)
		return l.jsxs("span", {
			className: "badge badge-info badge-sm gap-1",
			children: [
				l.jsx("i", { className: "fa-solid fa-spinner fa-spin" }),
				"processing soon",
			],
		});
	const a = Math.floor(t / 36e5),
		s = Math.floor((t % 36e5) / 6e4);
	return l.jsxs("span", {
		className: "badge badge-ghost badge-sm",
		children: [
			l.jsx("i", { className: "fa-solid fa-hourglass-half mr-1" }),
			a > 0 ? `in ${a}h ${s}m` : `in ${s} minutes`,
		],
	});
}
function V0() {
	const [e, t] = f.useState([]),
		[a, s] = f.useState([]),
		[n, i] = f.useState(null);
	return (
		f.useEffect(() => {
			async function c() {
				try {
					const r = await kt("/scheduled");
					t(r.upcoming || []), s(r.countByDate || []);
				} catch (r) {
					i(r.message || "Failed to load scheduled messages");
				}
			}
			c();
		}, []),
		l.jsx(Pe, {
			children: l.jsxs("div", {
				className: "container mx-auto px-4 py-8",
				children: [
					l.jsxs("div", {
						className:
							"flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8",
						children: [
							l.jsxs("div", {
								children: [
									l.jsxs("h1", {
										className: "text-3xl font-bold flex items-center gap-3",
										children: [
											l.jsx("i", {
												className: "fa-solid fa-clock text-primary",
											}),
											"Scheduled Messages",
										],
									}),
									l.jsx("p", {
										className: "text-base-content/60 mt-1",
										children: "View and manage your upcoming messages",
									}),
								],
							}),
							l.jsxs(ue, {
								to: "/compose",
								className: "btn btn-primary gap-2",
								children: [
									l.jsx("i", { className: "fa-solid fa-plus" }),
									"Schedule New",
								],
							}),
						],
					}),
					n &&
						l.jsx("div", {
							className: "alert alert-error mb-6",
							children: l.jsx("span", { children: n }),
						}),
					l.jsxs("div", {
						className: "grid grid-cols-1 xl:grid-cols-3 gap-8",
						children: [
							l.jsx("div", {
								className:
									"card bg-base-100 shadow-xl card-hover animate-fade-in-up",
								children: l.jsxs("div", {
									className: "card-body",
									children: [
										l.jsxs("h2", {
											className: "card-title gap-2",
											children: [
												l.jsx("i", {
													className: "fa-solid fa-calendar-days text-info",
												}),
												"Schedule Overview",
											],
										}),
										a.length > 0
											? l.jsxs(l.Fragment, {
													children: [
														l.jsx("ul", {
															className: "menu mt-4 bg-base-200/50 rounded-lg",
															children: a.map((c) =>
																l.jsx(
																	"li",
																	{
																		children: l.jsxs("a", {
																			className:
																				"flex justify-between items-center",
																			children: [
																				l.jsxs("span", {
																					className: "flex items-center gap-2",
																					children: [
																						l.jsx("i", {
																							className:
																								"fa-solid fa-calendar-day text-primary",
																						}),
																						new Date(c.date).toLocaleDateString(
																							"en-US",
																							{
																								weekday: "short",
																								month: "short",
																								day: "numeric",
																							},
																						),
																					],
																				}),
																				l.jsx("span", {
																					className: "badge badge-primary",
																					children: c.count,
																				}),
																			],
																		}),
																	},
																	c.date,
																),
															),
														}),
														l.jsx("div", {
															className: "card-actions justify-end mt-4",
															children: l.jsxs(ue, {
																to: "/calendar",
																className: "btn btn-ghost btn-sm gap-2",
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-calendar",
																	}),
																	"View Calendar",
																],
															}),
														}),
													],
												})
											: l.jsxs("div", {
													className: "text-center py-8 text-base-content/60",
													children: [
														l.jsx("i", {
															className:
																"fa-solid fa-calendar-xmark text-4xl opacity-30 mb-4",
														}),
														l.jsx("p", { children: "No scheduled messages" }),
													],
												}),
									],
								}),
							}),
							l.jsx("div", {
								className: "lg:col-span-2",
								children: l.jsx("div", {
									className:
										"card bg-base-100 shadow-xl card-hover animate-fade-in-up",
									children: l.jsxs("div", {
										className: "card-body",
										children: [
											l.jsxs("h2", {
												className: "card-title gap-2",
												children: [
													l.jsx("i", {
														className: "fa-solid fa-list-ol text-warning",
													}),
													"Upcoming Messages",
												],
											}),
											e.length > 0
												? l.jsx("div", {
														className: "space-y-4 mt-4",
														children: e.map((c) =>
															l.jsx(
																"div",
																{
																	className:
																		"card bg-base-200 hover:bg-base-300 transition-colors animate-fade-in-up",
																	children: l.jsx("div", {
																		className: "card-body p-4",
																		children: l.jsxs("div", {
																			className:
																				"flex flex-col sm:flex-row justify-between items-start gap-4",
																			children: [
																				l.jsxs("div", {
																					className: "flex-1",
																					children: [
																						l.jsxs("p", {
																							className:
																								"font-semibold font-mono text-sm flex items-center gap-2",
																							children: [
																								l.jsx("i", {
																									className:
																										"fa-solid fa-user text-primary",
																								}),
																								(c == null
																									? void 0
																									: c.recipient_name) ||
																									(c == null
																										? void 0
																										: c.recipient_phone),
																							],
																						}),
																						l.jsxs("p", {
																							className:
																								"text-sm text-base-content/60 mt-2 flex items-center gap-2",
																							children: [
																								l.jsxs("span", {
																									className:
																										"badge badge-sm badge-outline gap-1",
																									children: [
																										l.jsx("i", {
																											className: `fa-solid ${Y0[c.type] || "fa-message"}`,
																										}),
																										c.type,
																									],
																								}),
																								c.text &&
																									l.jsxs("span", {
																										className:
																											"truncate max-w-xs",
																										children: [
																											c.text.substring(0, 50),
																											c.text.length > 50
																												? "..."
																												: "",
																										],
																									}),
																							],
																						}),
																					],
																				}),
																				l.jsxs("div", {
																					className: "text-right shrink-0",
																					children: [
																						l.jsxs("p", {
																							className:
																								"text-sm font-semibold flex items-center gap-2 justify-end",
																							children: [
																								l.jsx("i", {
																									className:
																										"fa-solid fa-clock text-warning",
																								}),
																								new Date(
																									c.schedule_at,
																								).toLocaleString(),
																							],
																						}),
																						l.jsx("p", {
																							className:
																								"text-xs text-base-content/60 mt-1",
																							children: l.jsx(G0, {
																								scheduleAt: c.schedule_at,
																							}),
																						}),
																					],
																				}),
																			],
																		}),
																	}),
																},
																c.job_id,
															),
														),
													})
												: l.jsxs("div", {
														className: "text-center py-12 text-base-content/60",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-calendar-xmark text-6xl opacity-30 mb-4",
															}),
															l.jsx("p", {
																className: "text-xl",
																children: "No scheduled messages",
															}),
															l.jsx("p", {
																className: "text-sm mt-2 opacity-70",
																children:
																	"Schedule your first message to get started",
															}),
															l.jsxs(ue, {
																to: "/compose",
																className: "btn btn-primary mt-4 gap-2",
																children: [
																	l.jsx("i", { className: "fa-solid fa-plus" }),
																	"Schedule a message",
																],
															}),
														],
													}),
										],
									}),
								}),
							}),
						],
					}),
				],
			}),
		})
	);
}
function we(e) {
	return e.id || e._id;
}
function pr(e) {
	return e.phone_number || e.phoneNumber || "";
}
function Q0({ validated: e }) {
	return e === 1
		? l.jsxs("span", {
				className: "badge badge-success gap-1",
				children: [
					l.jsx("i", { className: "fa-brands fa-whatsapp text-xs" }),
					"On WhatsApp",
				],
			})
		: e === 2
			? l.jsxs("span", {
					className: "badge badge-warning gap-1",
					children: [
						l.jsx("i", { className: "fa-solid fa-user-slash text-xs" }),
						"Not on WhatsApp",
					],
				})
			: e === 3
				? l.jsxs("span", {
						className: "badge badge-error gap-1",
						children: [
							l.jsx("i", {
								className: "fa-solid fa-triangle-exclamation text-xs",
							}),
							"Invalid Number",
						],
					})
				: l.jsxs("span", {
						className: "badge badge-ghost gap-1",
						children: [
							l.jsx("i", { className: "fa-solid fa-circle-question text-xs" }),
							"Not Validated",
						],
					});
}
function X0() {
	const e = new Date().getHours();
	return e < 12 ? "Good morning" : e < 18 ? "Good afternoon" : "Good evening";
}
function Z0() {
	var il, pn;
	const e = f.useRef(null),
		t = f.useRef(null),
		a = f.useRef(null),
		s = f.useRef(null),
		n = f.useRef(null),
		i = f.useRef(null),
		c = f.useRef(null),
		[r, o] = f.useState([]),
		[u, h] = f.useState([]),
		[m, x] = f.useState([]),
		[g, N] = f.useState("contacts"),
		[E, j] = f.useState(!1),
		[d, p] = f.useState(""),
		[b, v] = f.useState(null),
		{ toasts: R, notify: T, dismiss: D } = nc(),
		[L, S] = f.useState(null),
		[z, H] = f.useState({ name: "", phone_number: "", notes: "" }),
		[w, Y] = f.useState(!1),
		[q, Q] = f.useState({ id: null, name: "", phone_number: "", notes: "" }),
		[U, _] = f.useState(!1),
		[k, V] = f.useState(""),
		[M, K] = f.useState(null),
		[ne, ae] = f.useState([]),
		[fe, Ye] = f.useState(""),
		[ie, rs] = f.useState(null),
		[Ot, Ya] = f.useState(!1),
		[ft, fn] = f.useState(null),
		[Dt, ll] = f.useState({ current: 0, total: 0, active: !1 }),
		[oa, oc] = f.useState({
			inserted: 0,
			skipped: 0,
			invalidFormat: 0,
			errors: [],
		});
	f.useEffect(() => {
		async function C() {
			try {
				const y = await kt("/contacts");
				o(y.contacts || []), h(y.groups || []);
			} catch (y) {
				S(y.message || "Failed to load contacts");
			}
		}
		C();
	}, []),
		f.useEffect(() => {
			let C = !1;
			function y() {
				const O = window.location.protocol === "https:" ? "wss:" : "ws:",
					B = new WebSocket(`${O}//${window.location.host}/ws`);
				(c.current = B),
					(B.onmessage = (me) => {
						const { event: ua, data: da } = JSON.parse(me.data);
						mn(ua, da);
					}),
					(B.onclose = () => {
						C || window.setTimeout(y, 3e3);
					});
			}
			return (
				y(),
				() => {
					var O;
					(C = !0), (O = c.current) == null || O.close();
				}
			);
		}, []);
	function mn(C, y) {
		C === "contact_validated"
			? o((O) =>
					O.map((B) => (we(B) === y.id ? { ...B, validated: y.validated } : B)),
				)
			: C === "validation_started"
				? ll({ current: 0, total: y.total, active: !0 })
				: C === "validation_progress"
					? ll((O) => ({ ...O, current: y.current }))
					: C === "validation_complete" &&
						(ll((O) => ({ ...O, active: !1 })),
						T(
							`Validated: ${y.onWhatsApp} on WhatsApp, ${y.notOnWhatsApp} not found`,
							"success",
						));
	}
	function mt(C) {
		if (!c.current || c.current.readyState !== WebSocket.OPEN) {
			T("WebSocket not connected", "error");
			return;
		}
		c.current.send(
			JSON.stringify({ event: "validate_contacts", data: { contactIds: C } }),
		);
	}
	function uc(C) {
		if (!d) return !0;
		const y = d.toLowerCase();
		return C.name.toLowerCase().includes(y) || pr(C).includes(y);
	}
	function os() {
		var C;
		H({ name: "", phone_number: "", notes: "" }),
			(C = e.current) == null || C.showModal();
	}
	async function hn(C) {
		var y;
		if ((C.preventDefault(), !z.name || !z.phone_number)) {
			T("Name and phone number are required", "error");
			return;
		}
		Y(!0);
		try {
			const B = await (
				await Z("/contacts", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(z),
				})
			).json();
			B.success
				? (o((me) => [B.data, ...me]),
					(y = e.current) == null || y.close(),
					T("Contact created! Validating...", "success"),
					mt([we(B.data)]))
				: T(B.error || "Failed to create contact", "error");
		} catch {
			T("Error creating contact", "error");
		} finally {
			Y(!1);
		}
	}
	async function nl() {
		if ((N("channels"), !(m.length > 0))) {
			j(!0);
			try {
				const C = await kt("/contacts/channels");
				x(C.channels || []);
			} catch {
				T("Failed to load channels", "error");
			} finally {
				j(!1);
			}
		}
	}
	async function dc(C) {
		var B, me;
		const y = C.target.files[0];
		if (!y) return;
		const O = new FormData();
		O.append("file", y);
		try {
			T("Uploading contacts...", "info");
			const da = await (
				await Z("/contacts/upload", { method: "POST", body: O })
			).json();
			da.success
				? (oc(da.data),
					(B = n.current) == null || B.showModal(),
					((me = da.data.insertedIds) == null ? void 0 : me.length) > 0 &&
						(T(
							`Validating ${da.data.insertedIds.length} new contacts...`,
							"info",
						),
						mt(da.data.insertedIds)))
				: T(da.error || "Upload failed", "error");
		} catch {
			T("Error uploading file", "error");
		} finally {
			C.target.value = "";
		}
	}
	async function fc() {
		if (!Ot) {
			Ya(!0);
			try {
				T("Validating contacts...", "info");
				const y = await (
					await Z("/contacts/validate-batch", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({}),
					})
				).json();
				y.success
					? T(
							`Validated: ${y.data.onWhatsApp} on WhatsApp, ${y.data.notOnWhatsApp} not found`,
							"success",
						)
					: T(y.error || "Validation failed", "error");
			} catch {
				T("Validation error", "error");
			} finally {
				Ya(!1);
			}
		}
	}
	async function mc(C) {
		if (ft !== C) {
			fn(C);
			try {
				const O = await (
					await Z(`/contacts/${C}/validate`, { method: "POST" })
				).json();
				O.success
					? T(
							`Contact: ${O.data.exists ? "On WhatsApp" : "Not found"}`,
							O.data.exists ? "success" : "warning",
						)
					: T(O.error || "Validation failed", "error");
			} catch {
				T("Validation error", "error");
			} finally {
				fn(null);
			}
		}
	}
	function hc(C) {
		var y;
		Q({ id: we(C), name: C.name, phone_number: pr(C), notes: C.notes || "" }),
			(y = s.current) == null || y.showModal();
	}
	async function pc(C) {
		var y;
		if ((C.preventDefault(), !U)) {
			_(!0);
			try {
				const B = await (
					await Z(`/contacts/${q.id}`, {
						method: "PUT",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							name: q.name,
							phone_number: q.phone_number,
							notes: q.notes,
						}),
					})
				).json();
				B.success
					? (o((me) =>
							me.map((ua) => (we(ua) === q.id ? { ...ua, ...B.data } : ua)),
						),
						T("Contact updated", "success"),
						(y = s.current) == null || y.close())
					: T(B.error || "Update failed", "error");
			} catch {
				T("Error updating contact", "error");
			} finally {
				_(!1);
			}
		}
	}
	async function xc(C) {
		if (window.confirm("Are you sure you want to delete this contact?"))
			try {
				(await Z(`/contacts/${C}`, { method: "DELETE" })).ok
					? (o((O) => O.filter((B) => we(B) !== C)),
						T("Contact deleted successfully", "success"))
					: T("Failed to delete contact", "error");
			} catch {
				T("Error deleting contact", "error");
			}
	}
	async function gc() {
		var C;
		if (k)
			try {
				const O = await (
					await Z("/contacts/groups", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ name: k }),
					})
				).json();
				O.success
					? (h((B) => [...B, O.data]),
						(C = t.current) == null || C.close(),
						T("Group created successfully", "success"))
					: T(O.error, "error");
			} catch {
				T("Error creating group", "error");
			}
	}
	async function bc(C) {
		if (window.confirm("Delete this group? Contacts will remain safe."))
			try {
				(await Z(`/contacts/groups/${C}`, { method: "DELETE" })).ok &&
					(h((O) => O.filter((B) => B.id !== C)),
					b === C && v(null),
					T("Group deleted successfully", "success"));
			} catch {
				T("Error deleting group", "error");
			}
	}
	async function yc(C) {
		var y;
		K(C), ae([]), (y = a.current) == null || y.showModal();
		try {
			const O = await kt(`/contacts/groups/${C}/members`);
			ae(O.members || []);
		} catch (O) {
			T(O.message || "Failed to load group members", "error");
		}
	}
	function vc() {
		return r.filter((C) => {
			const y = ne.some((B) => we(B) === we(C)),
				O = !fe || C.name.toLowerCase().includes(fe.toLowerCase());
			return !y && O;
		});
	}
	async function jc(C) {
		const y = r.find((O) => we(O) === C);
		ae((O) => [...O, y]);
		try {
			await Z(`/contacts/groups/${M}/members`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ contactIds: [C] }),
			}),
				T("Member added", "success");
		} catch {
			T("Failed to add member", "error"),
				ae((O) => O.filter((B) => we(B) !== C));
		}
	}
	async function Nc(C) {
		const y = ne.find((O) => we(O) === C);
		ae((O) => O.filter((B) => we(B) !== C));
		try {
			await Z(`/contacts/groups/${M}/members/${C}`, { method: "DELETE" }),
				T("Member removed", "info");
		} catch {
			T("Failed to remove member", "error"), ae((O) => [...O, y]);
		}
	}
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8",
			children: [
				L &&
					l.jsxs("div", {
						className: "alert alert-error mb-6",
						children: [
							l.jsx("i", { className: "fa-solid fa-circle-xmark" }),
							l.jsx("span", { children: L }),
							l.jsx("button", {
								className: "btn btn-sm btn-ghost",
								onClick: () => S(null),
								children: l.jsx("i", { className: "fa-solid fa-xmark" }),
							}),
						],
					}),
				l.jsxs("div", {
					className: "flex flex-col xl:flex-row gap-6",
					children: [
						l.jsx("div", {
							className: "w-full xl:w-1/4 space-y-4",
							children: l.jsx("div", {
								className: "card bg-base-100 shadow-xl animate-fade-in-up",
								children: l.jsxs("div", {
									className: "card-body p-4",
									children: [
										l.jsxs("div", {
											className: "flex justify-between items-center mb-4",
											children: [
												l.jsxs("h2", {
													className: "card-title text-lg gap-2",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-folder text-primary",
														}),
														"Groups",
													],
												}),
												l.jsx("button", {
													className: "btn btn-sm btn-circle btn-ghost",
													onClick: () => {
														var C;
														V(""), (C = t.current) == null || C.showModal();
													},
													children: l.jsx("i", {
														className: "fa-solid fa-plus",
													}),
												}),
											],
										}),
										l.jsxs("ul", {
											className: "menu bg-base-200 w-full rounded-box gap-2",
											children: [
												l.jsx("li", {
													children: l.jsxs("a", {
														onClick: () => v(null),
														className: `gap-2 ${b === null ? "menu-active" : ""}`,
														children: [
															l.jsx("i", { className: "fa-solid fa-users" }),
															l.jsx("span", {
																className: "flex-1",
																children: "All Contacts",
															}),
															l.jsx("span", {
																className: "badge badge-sm",
																children: r.length,
															}),
														],
													}),
												}),
												u.map((C) =>
													l.jsx(
														"li",
														{
															className: "pl-6",
															children: l.jsxs("div", {
																className: `flex items-center gap-2 w-full relative ${b === C.id ? "menu-active" : ""}`,
																children: [
																	l.jsxs("a", {
																		onClick: () => v(C.id),
																		className: "gap-2 flex-1 flex items-center",
																		children: [
																			l.jsx("i", {
																				className: "fa-solid fa-folder-open",
																			}),
																			l.jsx("span", {
																				className: "flex-1 truncate",
																				children: C.name,
																			}),
																			l.jsx("span", {
																				className: "badge badge-sm",
																				children: C.member_count,
																			}),
																		],
																	}),
																	l.jsxs("div", {
																		className:
																			"dropdown dropdown-left sm:dropdown-end relative",
																		children: [
																			l.jsx("div", {
																				tabIndex: 0,
																				role: "button",
																				className:
																					"btn btn-ghost btn-xs btn-circle",
																				children: l.jsx("i", {
																					className:
																						"fa-solid fa-ellipsis-vertical",
																				}),
																			}),
																			l.jsxs("ul", {
																				tabIndex: 0,
																				className:
																					"dropdown-content z-10 menu p-2 shadow-lg bg-base-100 rounded-box w-44 border border-base-200",
																				children: [
																					l.jsx("li", {
																						children: l.jsxs("a", {
																							onClick: () => yc(C.id),
																							className: "text-info gap-2",
																							children: [
																								l.jsx("i", {
																									className:
																										"fa-solid fa-users-gear",
																								}),
																								"Manage Members",
																							],
																						}),
																					}),
																					l.jsx("li", {
																						children: l.jsxs("a", {
																							onClick: () => bc(C.id),
																							className: "text-error gap-2",
																							children: [
																								l.jsx("i", {
																									className:
																										"fa-solid fa-trash",
																								}),
																								"Delete",
																							],
																						}),
																					}),
																				],
																			}),
																		],
																	}),
																],
															}),
														},
														C.id,
													),
												),
											],
										}),
									],
								}),
							}),
						}),
						l.jsx("div", {
							className: "w-full xl:w-3/4",
							children: l.jsx("div", {
								className: "card bg-base-100 shadow-xl animate-fade-in-up",
								children: l.jsx("div", {
									className: "card-body",
									children: l.jsxs("div", {
										className:
											"flex flex-col w-full justify-between items-center gap-4 mb-6",
										children: [
											l.jsxs("div", {
												children: [
													l.jsxs("h2", {
														className: "card-title text-2xl gap-2",
														children: [
															l.jsx("i", {
																className: `fa-solid ${g === "contacts" ? "fa-address-book text-primary" : "fa-bullhorn text-secondary"}`,
															}),
															l.jsx("span", {
																children:
																	g === "contacts" ? "Contacts" : "Channels",
															}),
														],
													}),
													l.jsx("p", {
														className: "text-sm text-base-content/70",
														children: X0(),
													}),
												],
											}),
											l.jsxs("div", {
												className: "flex flex-col gap-4 w-full items-center",
												children: [
													l.jsxs("div", {
														className: "tabs tabs-boxed",
														children: [
															l.jsx("a", {
																className: `tab ${g === "contacts" ? "tab-active" : ""}`,
																onClick: () => N("contacts"),
																children: "Contacts",
															}),
															l.jsx("a", {
																className: `tab ${g === "channels" ? "tab-active" : ""}`,
																onClick: nl,
																children: "Channels",
															}),
														],
													}),
													g === "contacts" &&
														l.jsxs("div", {
															className:
																"flex flex-col gap-2 flex-wrap justify-end w-full",
															children: [
																l.jsxs("div", {
																	className:
																		"form-control w-full sm:w-auto relative",
																	children: [
																		l.jsx("i", {
																			className:
																				"fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-base-content/50",
																		}),
																		l.jsx("input", {
																			type: "text",
																			value: d,
																			onChange: (C) => p(C.target.value),
																			placeholder: "Search contacts...",
																			className:
																				"input input-bordered w-full pl-10",
																		}),
																	],
																}),
																l.jsxs("div", {
																	className:
																		"flex justify-center items-center gap-2",
																	children: [
																		l.jsxs("div", {
																			className:
																				"dropdown dropdown-top flex-1 w-full",
																			children: [
																				l.jsxs("div", {
																					tabIndex: 0,
																					role: "button",
																					className:
																						"btn btn-outline gap-2 w-full",
																					children: [
																						l.jsx("i", {
																							className:
																								"fa-solid fa-file-import",
																						}),
																						l.jsx("span", {
																							className: "hidden sm:inline",
																							children: "Import",
																						}),
																					],
																				}),
																				l.jsxs("ul", {
																					tabIndex: 0,
																					className:
																						"dropdown-content flex-1 w-full z-10 menu p-2 shadow-lg bg-base-100 rounded-box border border-base-200",
																					children: [
																						l.jsx("li", {
																							children: l.jsxs("label", {
																								className:
																									"gap-2 cursor-pointer",
																								children: [
																									l.jsx("i", {
																										className:
																											"fa-solid fa-file-csv text-success",
																									}),
																									"Upload CSV/Excel",
																									l.jsx("input", {
																										type: "file",
																										accept: ".csv,.xlsx,.xls",
																										className: "hidden",
																										onChange: dc,
																									}),
																								],
																							}),
																						}),
																						l.jsx("li", {
																							children: l.jsxs("a", {
																								href: "/templates/contacts-template.csv",
																								download: !0,
																								className: "gap-2",
																								children: [
																									l.jsx("i", {
																										className:
																											"fa-solid fa-download text-info",
																									}),
																									"Download Template",
																								],
																							}),
																						}),
																					],
																				}),
																			],
																		}),
																		l.jsxs("button", {
																			className:
																				"btn btn-outline btn-info gap-2 flex-1",
																			onClick: fc,
																			disabled: Ot || Dt.active,
																			children: [
																				l.jsx("i", {
																					className: `fa-solid fa-check-double ${Ot || Dt.active ? "animate-spin" : ""}`,
																				}),
																				l.jsx("span", {
																					className: "hidden sm:inline",
																					children:
																						Ot || Dt.active
																							? "Validating..."
																							: "Validate All",
																				}),
																			],
																		}),
																		l.jsxs("button", {
																			className: "btn btn-primary gap-2 flex-1",
																			onClick: os,
																			children: [
																				l.jsx("i", {
																					className: "fa-solid fa-plus",
																				}),
																				l.jsx("span", {
																					className: "hidden sm:inline",
																					children: "Add Contact",
																				}),
																			],
																		}),
																	],
																}),
															],
														}),
												],
											}),
											Dt.active &&
												l.jsx("div", {
													className: "w-full mb-4",
													children: l.jsxs("div", {
														className:
															"flex items-center gap-3 p-3 bg-info/10 rounded-lg",
														children: [
															l.jsx("span", {
																className:
																	"loading loading-spinner loading-sm text-info",
															}),
															l.jsxs("div", {
																className: "flex-1",
																children: [
																	l.jsxs("div", {
																		className:
																			"flex justify-between text-sm mb-1",
																		children: [
																			l.jsx("span", {
																				className: "font-medium",
																				children: "Validating contacts...",
																			}),
																			l.jsxs("span", {
																				children: [Dt.current, "/", Dt.total],
																			}),
																		],
																	}),
																	l.jsx("progress", {
																		className: "progress progress-info w-full",
																		value: Dt.current,
																		max: Dt.total,
																	}),
																],
															}),
														],
													}),
												}),
											g === "contacts" &&
												l.jsx("div", {
													className: "overflow-x-auto w-full",
													children: l.jsxs("table", {
														className: "table table-zebra w-full",
														children: [
															l.jsx("thead", {
																children: l.jsxs("tr", {
																	children: [
																		l.jsx("th", { children: "Name" }),
																		l.jsx("th", { children: "Phone" }),
																		l.jsx("th", {
																			className: "hidden sm:table-cell",
																			children: "Status",
																		}),
																		l.jsx("th", {
																			className: "hidden md:table-cell",
																			children: "Notes",
																		}),
																		l.jsx("th", {
																			className: "text-right",
																			children: "Actions",
																		}),
																	],
																}),
															}),
															l.jsxs("tbody", {
																children: [
																	r.filter(uc).map((C) =>
																		l.jsxs(
																			"tr",
																			{
																				className: "hover",
																				children: [
																					l.jsxs("td", {
																						className:
																							"font-bold flex items-center gap-2 max-w-[180px] truncate",
																						children: [
																							l.jsx("div", {
																								className: "avatar placeholder",
																								children: l.jsx("div", {
																									className:
																										"bg-primary text-primary-content rounded-full w-8 flex items-center justify-center",
																									children: l.jsx("span", {
																										className: "text-xs",
																										children: C.name
																											.charAt(0)
																											.toUpperCase(),
																									}),
																								}),
																							}),
																							C.name,
																						],
																					}),
																					l.jsx("td", {
																						className: "font-mono text-sm",
																						children: pr(C),
																					}),
																					l.jsx("td", {
																						className:
																							"hidden sm:table-cell max-w-[180px] truncate",
																						children: l.jsx(Q0, {
																							validated: C.validated,
																						}),
																					}),
																					l.jsx("td", {
																						className:
																							"text-sm hidden md:table-cell max-w-[250px] truncate",
																						children: C.notes || "-",
																					}),
																					l.jsx("td", {
																						className: "text-right",
																						children: l.jsxs("div", {
																							className:
																								"flex gap-1 justify-end",
																							children: [
																								l.jsx("button", {
																									className:
																										"btn btn-ghost btn-sm btn-square text-info",
																									onClick: () => mc(we(C)),
																									disabled: ft === we(C),
																									title: "Validate on WhatsApp",
																									children: l.jsx("i", {
																										className: `fa-solid fa-circle-check ${ft === we(C) ? "animate-spin" : ""}`,
																									}),
																								}),
																								l.jsx("button", {
																									className:
																										"btn btn-ghost btn-sm btn-square text-warning",
																									onClick: () => hc(C),
																									title: "Edit contact",
																									children: l.jsx("i", {
																										className:
																											"fa-solid fa-pen",
																									}),
																								}),
																								l.jsx("button", {
																									className:
																										"btn btn-ghost btn-sm btn-square text-error",
																									onClick: () => xc(we(C)),
																									title: "Delete contact",
																									children: l.jsx("i", {
																										className:
																											"fa-solid fa-trash",
																									}),
																								}),
																							],
																						}),
																					}),
																				],
																			},
																			we(C),
																		),
																	),
																	r.length === 0 &&
																		l.jsx("tr", {
																			children: l.jsxs("td", {
																				colSpan: "5",
																				className:
																					"text-center py-8 opacity-50",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-user-plus text-4xl mb-4 opacity-30 block",
																					}),
																					"No contacts found. Add one to get started!",
																				],
																			}),
																		}),
																],
															}),
														],
													}),
												}),
											g === "channels" &&
												l.jsx("div", {
													className: "w-full",
													children: E
														? l.jsxs("div", {
																className:
																	"p-8 text-center text-base-content/50",
																children: [
																	l.jsx("span", {
																		className:
																			"loading loading-spinner loading-lg",
																	}),
																	l.jsx("p", {
																		className: "mt-2",
																		children: "Loading channels...",
																	}),
																],
															})
														: l.jsxs("div", {
																children: [
																	l.jsx("div", {
																		className:
																			"grid grid-cols-1 md:grid-cols-2 gap-4",
																		children: m.map((C) => {
																			var y;
																			return l.jsx(
																				"div",
																				{
																					className:
																						"card bg-base-200 hover:bg-base-300 transition-colors cursor-pointer border border-base-content/5",
																					onClick: () => {
																						var O;
																						rs(C),
																							(O = i.current) == null ||
																								O.showModal();
																					},
																					children: l.jsxs("div", {
																						className:
																							"card-body p-4 flex-row gap-4 items-center",
																						children: [
																							l.jsx("div", {
																								className: `avatar ${C.image ? "" : "placeholder"}`,
																								children: l.jsx("div", {
																									className:
																										"w-12 h-12 rounded-full bg-neutral text-neutral-content",
																									children: l.jsx("span", {
																										className:
																											"text-xl flex items-center justify-center h-full",
																										children:
																											((y = C.name) == null
																												? void 0
																												: y.charAt(0)) || "?",
																									}),
																								}),
																							}),
																							l.jsxs("div", {
																								className: "flex-1 min-w-0",
																								children: [
																									l.jsxs("div", {
																										className:
																											"flex items-center gap-2",
																										children: [
																											l.jsx("h3", {
																												className:
																													"font-bold text-lg truncate",
																												children: C.name,
																											}),
																											C.is_verified &&
																												l.jsx("i", {
																													className:
																														"fa-solid fa-circle-check text-success text-xs",
																												}),
																										],
																									}),
																									l.jsxs("div", {
																										className:
																											"flex gap-2 text-xs opacity-70",
																										children: [
																											l.jsx("span", {
																												className:
																													"badge badge-sm badge-outline",
																												children: C.role,
																											}),
																											C.subscriber_count > 0 &&
																												l.jsxs("span", {
																													children: [
																														new Intl.NumberFormat().format(
																															C.subscriber_count,
																														),
																														" subs",
																													],
																												}),
																										],
																									}),
																								],
																							}),
																							l.jsx("div", {
																								children: l.jsx("i", {
																									className:
																										"fa-solid fa-chevron-right opacity-30",
																								}),
																							}),
																						],
																					}),
																				},
																				C.jid,
																			);
																		}),
																	}),
																	m.length === 0 &&
																		l.jsxs("div", {
																			className: "text-center py-12 opacity-50",
																			children: [
																				l.jsx("i", {
																					className:
																						"fa-solid fa-bullhorn text-4xl mb-4 opacity-30 block",
																				}),
																				"No owned/admin channels found",
																			],
																		}),
																],
															}),
												}),
										],
									}),
								}),
							}),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: e,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-user-plus text-primary",
										}),
										"Add New Contact",
									],
								}),
								l.jsxs("form", {
									onSubmit: hn,
									className: "space-y-4",
									children: [
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-user text-base-content/50",
															}),
															"Name",
														],
													}),
												}),
												l.jsx("input", {
													type: "text",
													value: z.name,
													onChange: (C) => H({ ...z, name: C.target.value }),
													className: "input input-bordered w-full",
													required: !0,
												}),
											],
										}),
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-phone text-base-content/50",
															}),
															"Phone Number (with country code)",
														],
													}),
												}),
												l.jsx("input", {
													type: "text",
													value: z.phone_number,
													onChange: (C) =>
														H({ ...z, phone_number: C.target.value }),
													className: "input input-bordered w-full",
													placeholder: "e.g. 201012345678",
													required: !0,
												}),
											],
										}),
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-sticky-note text-base-content/50",
															}),
															"Notes",
														],
													}),
												}),
												l.jsx("textarea", {
													value: z.notes,
													onChange: (C) => H({ ...z, notes: C.target.value }),
													className: "textarea textarea-bordered h-24",
												}),
											],
										}),
										l.jsxs("div", {
											className: "modal-action",
											children: [
												l.jsx("button", {
													type: "button",
													className: "btn",
													onClick: () => {
														var C;
														return (C = e.current) == null ? void 0 : C.close();
													},
													children: "Cancel",
												}),
												l.jsxs("button", {
													type: "submit",
													className: "btn btn-primary gap-2",
													disabled: w,
													children: [
														l.jsx("i", {
															className: `fa-solid ${w ? "fa-spinner animate-spin" : "fa-check"}`,
														}),
														l.jsx("span", {
															children: w ? "Creating..." : "Save Contact",
														}),
													],
												}),
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: t,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-folder-plus text-primary",
										}),
										"Create New Group",
									],
								}),
								l.jsxs("div", {
									className: "form-control w-full",
									children: [
										l.jsx("label", {
											className: "label",
											children: l.jsxs("span", {
												className: "label-text flex items-center gap-2",
												children: [
													l.jsx("i", {
														className: "fa-solid fa-tag text-base-content/50",
													}),
													"Group Name",
												],
											}),
										}),
										l.jsx("input", {
											type: "text",
											value: k,
											onChange: (C) => V(C.target.value),
											className: "input input-bordered w-full",
										}),
									],
								}),
								l.jsxs("div", {
									className: "modal-action",
									children: [
										l.jsx("button", {
											className: "btn",
											onClick: () => {
												var C;
												return (C = t.current) == null ? void 0 : C.close();
											},
											children: "Cancel",
										}),
										l.jsxs("button", {
											className: "btn btn-primary gap-2",
											onClick: gc,
											children: [
												l.jsx("i", { className: "fa-solid fa-check" }),
												"Create",
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: a,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box w-11/12 max-w-3xl",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-users-gear text-primary",
										}),
										"Manage Group Members",
									],
								}),
								l.jsxs("div", {
									className: "flex gap-4 h-96",
									children: [
										l.jsxs("div", {
											className: "flex-1 flex flex-col border rounded-lg p-2",
											children: [
												l.jsxs("h4", {
													className:
														"font-bold text-sm mb-2 text-center text-base-content/70 flex items-center justify-center gap-2",
													children: [
														l.jsx("i", { className: "fa-solid fa-users" }),
														"Available Contacts",
													],
												}),
												l.jsx("input", {
													type: "text",
													value: fe,
													onChange: (C) => Ye(C.target.value),
													placeholder: "Search...",
													className:
														"input input-sm input-bordered mb-2 w-full",
												}),
												l.jsx("div", {
													className: "overflow-y-auto flex-1 space-y-1",
													children: vc().map((C) =>
														l.jsxs(
															"div",
															{
																className:
																	"flex justify-between items-center p-2 hover:bg-base-200 rounded cursor-pointer group",
																onClick: () => jc(we(C)),
																children: [
																	l.jsx("span", {
																		className: "text-sm",
																		children: C.name,
																	}),
																	l.jsx("span", {
																		className:
																			"btn btn-xs btn-ghost btn-circle text-success opacity-0 group-hover:opacity-100",
																		children: l.jsx("i", {
																			className: "fa-solid fa-plus",
																		}),
																	}),
																],
															},
															we(C),
														),
													),
												}),
											],
										}),
										l.jsxs("div", {
											className:
												"flex-1 flex flex-col border rounded-lg p-2 bg-base-200/50",
											children: [
												l.jsxs("h4", {
													className:
														"font-bold text-sm mb-2 text-center text-base-content/70 flex items-center justify-center gap-2",
													children: [
														l.jsx("i", { className: "fa-solid fa-user-group" }),
														"Current Members",
													],
												}),
												l.jsxs("div", {
													className: "overflow-y-auto flex-1 space-y-1",
													children: [
														ne.map((C) =>
															l.jsxs(
																"div",
																{
																	className:
																		"flex justify-between items-center p-2 bg-base-100 rounded shadow-sm",
																	children: [
																		l.jsx("span", {
																			className: "text-sm",
																			children: C.name,
																		}),
																		l.jsx("button", {
																			className:
																				"btn btn-xs btn-ghost btn-circle text-error",
																			onClick: () => Nc(we(C)),
																			children: l.jsx("i", {
																				className: "fa-solid fa-xmark",
																			}),
																		}),
																	],
																},
																we(C),
															),
														),
														ne.length === 0 &&
															l.jsxs("div", {
																className:
																	"text-center text-xs opacity-50 mt-10",
																children: [
																	l.jsx("i", {
																		className:
																			"fa-solid fa-users-slash text-2xl mb-2 opacity-30 block",
																	}),
																	"No members yet",
																],
															}),
													],
												}),
											],
										}),
									],
								}),
								l.jsx("div", {
									className: "modal-action",
									children: l.jsx("button", {
										className: "btn",
										onClick: () => {
											var C;
											return (C = a.current) == null ? void 0 : C.close();
										},
										children: "Done",
									}),
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: s,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-user-pen text-warning",
										}),
										"Edit Contact",
									],
								}),
								l.jsxs("form", {
									onSubmit: pc,
									className: "space-y-4",
									children: [
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-user text-base-content/50",
															}),
															"Name",
														],
													}),
												}),
												l.jsx("input", {
													type: "text",
													value: q.name,
													onChange: (C) => Q({ ...q, name: C.target.value }),
													className: "input input-bordered w-full",
													required: !0,
												}),
											],
										}),
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-phone text-base-content/50",
															}),
															"Phone Number (with country code)",
														],
													}),
												}),
												l.jsx("input", {
													type: "text",
													value: q.phone_number,
													onChange: (C) =>
														Q({ ...q, phone_number: C.target.value }),
													className: "input input-bordered w-full",
													placeholder: "e.g. 201012345678",
													required: !0,
												}),
											],
										}),
										l.jsxs("div", {
											className: "form-control",
											children: [
												l.jsx("label", {
													className: "label",
													children: l.jsxs("span", {
														className: "label-text flex items-center gap-2",
														children: [
															l.jsx("i", {
																className:
																	"fa-solid fa-sticky-note text-base-content/50",
															}),
															"Notes",
														],
													}),
												}),
												l.jsx("textarea", {
													value: q.notes,
													onChange: (C) => Q({ ...q, notes: C.target.value }),
													className: "textarea textarea-bordered h-24",
												}),
											],
										}),
										l.jsxs("div", {
											className: "modal-action",
											children: [
												l.jsx("button", {
													type: "button",
													className: "btn",
													onClick: () => {
														var C;
														return (C = s.current) == null ? void 0 : C.close();
													},
													children: "Cancel",
												}),
												l.jsxs("button", {
													type: "submit",
													className: "btn btn-warning gap-2",
													disabled: U,
													children: [
														l.jsx("i", {
															className: `fa-solid fa-check ${U ? "animate-spin" : ""}`,
														}),
														l.jsx("span", {
															children: U ? "Saving..." : "Save Changes",
														}),
													],
												}),
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: n,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-file-import text-success",
										}),
										"Import Results",
									],
								}),
								l.jsxs("div", {
									className: "space-y-3",
									children: [
										l.jsxs("div", {
											className: "stats stats-vertical w-full shadow",
											children: [
												l.jsxs("div", {
													className: "stat",
													children: [
														l.jsx("div", {
															className: "stat-title",
															children: "Inserted",
														}),
														l.jsx("div", {
															className: "stat-value text-success",
															children: oa.inserted,
														}),
													],
												}),
												l.jsxs("div", {
													className: "stat",
													children: [
														l.jsx("div", {
															className: "stat-title",
															children: "Skipped (duplicates)",
														}),
														l.jsx("div", {
															className: "stat-value text-warning",
															children: oa.skipped,
														}),
													],
												}),
												l.jsxs("div", {
													className: "stat",
													children: [
														l.jsx("div", {
															className: "stat-title",
															children: "Invalid Format",
														}),
														l.jsx("div", {
															className: "stat-value text-error",
															children: oa.invalidFormat,
														}),
													],
												}),
											],
										}),
										((il = oa.errors) == null ? void 0 : il.length) > 0 &&
											l.jsx("div", {
												className: "alert alert-warning",
												children: l.jsxs("div", {
													children: [
														l.jsx("h4", {
															className: "font-bold",
															children: "Errors:",
														}),
														l.jsx("ul", {
															className: "text-xs mt-1 list-disc list-inside",
															children: oa.errors.slice(0, 5).map((C, y) =>
																l.jsx(
																	"li",
																	{
																		children: C.name
																			? `${C.name}: ${C.error}`
																			: `Row ${C.row}: ${C.reason}`,
																	},
																	y,
																),
															),
														}),
													],
												}),
											}),
									],
								}),
								l.jsx("div", {
									className: "modal-action",
									children: l.jsx("button", {
										className: "btn btn-primary",
										onClick: () => {
											var C;
											(C = n.current) == null || C.close(),
												window.location.reload();
										},
										children: "Done",
									}),
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsxs("dialog", {
					ref: i,
					className: "modal",
					children: [
						l.jsxs("div", {
							className: "modal-box max-w-lg",
							children: [
								l.jsxs("h3", {
									className: "font-bold text-lg mb-4 flex items-center gap-2",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-bullhorn text-primary",
										}),
										"Channel Details",
									],
								}),
								ie &&
									l.jsxs("div", {
										className: "py-2 space-y-4",
										children: [
											l.jsxs("div", {
												className:
													"flex items-center gap-4 p-4 bg-base-200 rounded-lg",
												children: [
													l.jsx("div", {
														className: `avatar ${ie.image ? "" : "placeholder"}`,
														children: l.jsx("div", {
															className:
																"w-16 h-16 rounded-full bg-neutral text-neutral-content",
															children: l.jsx("span", {
																className:
																	"text-2xl flex items-center justify-center h-full",
																children:
																	((pn = ie.name) == null
																		? void 0
																		: pn.charAt(0)) || "?",
															}),
														}),
													}),
													l.jsxs("div", {
														className: "flex-1",
														children: [
															l.jsxs("div", {
																className: "flex items-center gap-2",
																children: [
																	l.jsx("h3", {
																		className: "font-bold text-xl",
																		children: ie.name,
																	}),
																	ie.is_verified &&
																		l.jsx("i", {
																			className:
																				"fa-solid fa-circle-check text-success",
																		}),
																],
															}),
															l.jsxs("div", {
																className: "flex flex-wrap gap-2 mt-1",
																children: [
																	l.jsx("span", {
																		className: "badge badge-primary",
																		children: ie.role,
																	}),
																	ie.subscriber_count > 0 &&
																		l.jsxs("span", {
																			className: "badge badge-ghost",
																			children: [
																				new Intl.NumberFormat().format(
																					ie.subscriber_count,
																				),
																				" subscribers",
																			],
																		}),
																	ie.is_muted &&
																		l.jsxs("span", {
																			className: "badge badge-warning gap-1",
																			children: [
																				l.jsx("i", {
																					className:
																						"fa-solid fa-bell-slash text-xs",
																				}),
																				"Muted",
																			],
																		}),
																],
															}),
														],
													}),
												],
											}),
											ie.description &&
												l.jsxs("div", {
													className: "p-3 bg-base-200 rounded-lg",
													children: [
														l.jsx("div", {
															className: "text-xs uppercase opacity-50 mb-2",
															children: "Description",
														}),
														l.jsx("p", {
															className: "text-sm whitespace-pre-wrap",
															children: ie.description,
														}),
													],
												}),
											l.jsxs("div", {
												className:
													"flex items-center gap-3 p-3 bg-base-200 rounded-lg",
												children: [
													l.jsx("i", {
														className: "fa-solid fa-fingerprint text-info",
													}),
													l.jsxs("div", {
														className: "flex-1 min-w-0",
														children: [
															l.jsx("div", {
																className: "text-xs uppercase opacity-50",
																children: "Channel ID",
															}),
															l.jsx("span", {
																className: "font-mono text-sm break-all",
																children: ie.jid,
															}),
														],
													}),
												],
											}),
											ie.invite_code &&
												l.jsxs("div", {
													className:
														"flex items-center gap-3 p-3 bg-base-200 rounded-lg",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-link text-success",
														}),
														l.jsxs("div", {
															className: "flex-1 min-w-0",
															children: [
																l.jsx("div", {
																	className: "text-xs uppercase opacity-50",
																	children: "Invite Link",
																}),
																l.jsx("a", {
																	href: `https://whatsapp.com/channel/${ie.invite_code}`,
																	target: "_blank",
																	rel: "noreferrer",
																	className:
																		"link link-primary text-sm break-all",
																	children: `whatsapp.com/channel/${ie.invite_code}`,
																}),
															],
														}),
														l.jsx("button", {
															className: "btn btn-sm btn-ghost btn-square",
															onClick: () => {
																navigator.clipboard.writeText(
																	`https://whatsapp.com/channel/${ie.invite_code}`,
																),
																	T("Link copied!", "success");
															},
															children: l.jsx("i", {
																className: "fa-solid fa-copy",
															}),
														}),
													],
												}),
											ie.created_at &&
												l.jsxs("div", {
													className:
														"flex items-center gap-3 p-3 bg-base-200 rounded-lg",
													children: [
														l.jsx("i", {
															className:
																"fa-solid fa-calendar-plus text-warning",
														}),
														l.jsxs("div", {
															children: [
																l.jsx("div", {
																	className: "text-xs uppercase opacity-50",
																	children: "Added to DB",
																}),
																l.jsx("span", {
																	className: "text-sm",
																	children: new Date(
																		ie.created_at,
																	).toLocaleString(),
																}),
															],
														}),
													],
												}),
										],
									}),
								l.jsxs("div", {
									className: "modal-action",
									children: [
										(ie == null ? void 0 : ie.invite_code) &&
											l.jsxs("a", {
												href: `https://whatsapp.com/channel/${ie.invite_code}`,
												target: "_blank",
												rel: "noreferrer",
												className: "btn btn-success gap-2",
												children: [
													l.jsx("i", { className: "fa-brands fa-whatsapp" }),
													"Open in WhatsApp",
												],
											}),
										l.jsxs("button", {
											className: "btn btn-ghost gap-2",
											onClick: () => {
												var C;
												return (C = i.current) == null ? void 0 : C.close();
											},
											children: [
												l.jsx("i", { className: "fa-solid fa-xmark" }),
												"Close",
											],
										}),
									],
								}),
							],
						}),
						l.jsx("form", {
							method: "dialog",
							className: "modal-backdrop",
							children: l.jsx("button", { children: "close" }),
						}),
					],
				}),
				l.jsx(ic, { toasts: R, onDismiss: D }),
			],
		}),
	});
}
const $0 = [
		{ id: "contact", label: "WA Contact", icon: "fa-solid fa-user" },
		{
			id: "local_contact",
			label: "Local Contact",
			icon: "fa-solid fa-address-book",
		},
		{ id: "group", label: "WA Group", icon: "fa-solid fa-users" },
		{
			id: "contact_group",
			label: "Local Group",
			icon: "fa-solid fa-folder-open",
		},
		{ id: "label", label: "Label", icon: "fa-solid fa-tag" },
		{ id: "channel", label: "Channel", icon: "fa-solid fa-bullhorn" },
		{ id: "status", label: "My Status", icon: "fa-solid fa-circle-dot" },
		{ id: "custom", label: "Manual", icon: "fa-solid fa-phone" },
		{ id: "jid", label: "Custom JID", icon: "fa-solid fa-code" },
	],
	K0 = {
		image: "image/jpeg,image/png,image/gif,image/webp",
		video: "video/mp4,video/webm,video/quicktime",
		audio: "audio/mpeg,audio/ogg,audio/wav,audio/mp3,audio/m4a",
		document:
			"application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain",
		album:
			"image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime",
	};
function Df(e) {
	if (e === 0) return "0 B";
	const t = 1024,
		a = ["B", "KB", "MB", "GB", "TB"],
		s = Math.floor(Math.log(e) / Math.log(t));
	return `${parseFloat((e / t ** s).toFixed(2))} ${a[s]}`;
}
function J0(e) {
	const t = Math.floor(e / 60),
		a = Math.floor(e % 60);
	return `${t}:${a.toString().padStart(2, "0")}`;
}
function F0() {
	const e = new Date(),
		t = e.getTimezoneOffset() * 6e4;
	return new Date(e.getTime() - t).toISOString().slice(0, 16);
}
function W0() {
	const e = new Date();
	return (
		e.setHours(e.getHours() + 1),
		e.setMinutes(Math.ceil(e.getMinutes() / 5) * 5),
		e.setSeconds(0),
		new Date(e.getTime() - e.getTimezoneOffset() * 6e4)
			.toISOString()
			.slice(0, 16)
	);
}
function P0() {
	const [e, t] = f.useState(null),
		[a, s] = f.useState(null),
		[n, i] = f.useState("contact"),
		[c, r] = f.useState(""),
		[o, u] = f.useState(""),
		[h, m] = f.useState(""),
		[x, g] = f.useState(""),
		[N, E] = f.useState(!0),
		[j, d] = f.useState("text"),
		[p, b] = f.useState(""),
		[v, R] = f.useState([]),
		[T, D] = f.useState(""),
		[L, S] = f.useState(!1),
		[z, H] = f.useState(!1),
		[w, Y] = f.useState(""),
		[q, Q] = f.useState(""),
		[U, _] = f.useState(!1),
		[k, V] = f.useState(null),
		[M, K] = f.useState(null),
		[ne, ae] = f.useState({}),
		[fe, Ye] = f.useState({}),
		ie = f.useRef(null),
		[rs, Ot] = f.useState([]),
		Ya = f.useRef(null),
		ft = f.useRef(null);
	f.useEffect(() => {
		async function y() {
			try {
				const O = await kt("/compose");
				t(O);
			} catch (O) {
				s(O.message || "Failed to load compose page");
			}
		}
		y();
	}, []),
		f.useEffect(() => {
			n !== "custom" && Dt(),
				n !== "label" && Ot([]),
				n === "channel" && j === "document" && (d("text"), mt()),
				n === "status" &&
					["document", "album"].includes(j) &&
					(d("text"), mt());
		}, [n]),
		f.useEffect(() => {
			n === "label" && c && oc(c);
		}, [c, n]);
	function fn() {
		if (ft.current || !Ya.current || !window.intlTelInput) return;
		const y = window.intlTelInput(Ya.current, {
			initialCountry: "auto",
			geoIpLookup: (O) => {
				fetch("https://ipapi.co/json")
					.then((B) => B.json())
					.then((B) => O(B.country_code))
					.catch(() => O("EG"));
			},
			utilsScript:
				"https://cdn.jsdelivr.net/npm/intl-tel-input@25.3.1/build/js/utils.js",
			separateDialCode: !0,
			nationalMode: !1,
			formatOnDisplay: !0,
			placeholderNumberType: "MOBILE",
			preferredCountries: ["eg", "sa", "ae", "us", "gb"],
			containerClass: "w-full",
			dropdownContainer: document.body,
		});
		(ft.current = y), Ya.current.addEventListener("countrychange", () => E(!0));
	}
	function Dt() {
		var y;
		(y = ft.current) == null || y.destroy(), (ft.current = null);
	}
	function ll() {
		return ft.current ? ft.current.getNumber() : h;
	}
	function oa() {
		ft.current && h ? E(ft.current.isValidNumber()) : E(!!h);
	}
	async function oc(y) {
		if (!y) return Ot([]);
		try {
			Ot([]);
			const O = await kt(
				`/compose/label-chats?labelId=${encodeURIComponent(y)}`,
			);
			Ot(O.chats || []);
		} catch {
			Ot([]);
		}
	}
	function mn(y) {
		d(y), y === "text" && mt();
	}
	function mt() {
		nl(),
			ae({}),
			Ye({}),
			R(
				(y) => (
					y.forEach((O) => O.preview && URL.revokeObjectURL(O.preview)), []
				),
			),
			D("");
	}
	function uc(y) {
		M === y && nl(),
			R((O) => {
				const B = O[y];
				return (
					B != null && B.preview && URL.revokeObjectURL(B.preview),
					O.filter((me, ua) => ua !== y)
				);
			}),
			ae((O) => {
				const B = { ...O };
				return delete B[y], B;
			}),
			Ye((O) => {
				const B = { ...O };
				return delete B[y], B;
			});
	}
	function os(y, O) {
		V({ type: O, src: y.preview });
	}
	function hn(y, O) {
		if (M === O && ie.current) {
			ie.current.pause(), K(null);
			return;
		}
		nl();
		const B = new Audio(y.preview);
		(ie.current = B),
			K(O),
			B.addEventListener("timeupdate", () => {
				B.duration &&
					(ae((me) => ({ ...me, [O]: (B.currentTime / B.duration) * 100 })),
					Ye((me) => ({ ...me, [O]: B.currentTime })));
			}),
			B.addEventListener("ended", () => {
				K(null),
					ae((me) => ({ ...me, [O]: 0 })),
					Ye((me) => ({ ...me, [O]: 0 }));
			}),
			B.play();
	}
	function nl() {
		var y;
		(y = ie.current) == null || y.pause(), (ie.current = null), K(null);
	}
	function dc(y) {
		d(y.type), y.type === "text" ? b(y.content) : D(y.content);
	}
	function fc(y) {
		const B = Array.from(y.target.files).map((me) => ({
			file: me,
			preview: ["image", "video", "audio"].includes(j)
				? URL.createObjectURL(me)
				: null,
		}));
		R((me) => [...me, ...B]), (y.target.value = "");
	}
	const mc = j === "text" ? p.length > 0 : v.length > 0,
		hc = K0[j] || "",
		pc = (() => {
			if (o) return o.length > 20 ? `${o.slice(0, 20)}…` : o;
			if (!c) return "—";
			const y = c.split("@")[0];
			return y.length > 20 ? `${y.slice(0, 20)}…` : y;
		})(),
		xc = (() => {
			let y = !1;
			return (
				[
					"contact",
					"group",
					"channel",
					"local_contact",
					"contact_group",
					"label",
				].includes(n)
					? (y = !!c)
					: n === "custom"
						? (y = !!h && N)
						: n === "jid"
							? (y = !!x)
							: n === "status" && (y = !0),
				!(
					!y ||
					(j === "text" && !p) ||
					(j !== "text" && v.length === 0) ||
					(z && !w)
				)
			);
		})();
	async function gc(y) {
		y.preventDefault(), _(!0);
		const O = new FormData();
		O.append("targetType", n),
			n === "custom"
				? O.append("target", ll())
				: n === "jid"
					? O.append("target", x)
					: n === "status"
						? O.append("target", "status@broadcast")
						: O.append("target", c),
			O.append("messageType", j),
			O.append("text", p),
			O.append("caption", T),
			O.append("ptt", L),
			v.forEach((B) => O.append("media", B.file)),
			z &&
				w &&
				(O.append("scheduleAt", new Date(w).toISOString()),
				q && O.append("recurrence", q));
		try {
			const me = await (
				await Z("/compose", { method: "POST", body: O })
			).json();
			me.success
				? (s(null), window.setTimeout(() => window.location.reload(), 2e3))
				: s(me.error || "Failed to send message");
		} catch {
			s("Network error");
		} finally {
			_(!1);
		}
	}
	if (!e)
		return l.jsx(Pe, {
			children: l.jsx("div", {
				className: "container mx-auto px-4 py-8",
				children: a
					? l.jsx("div", {
							className: "alert alert-error",
							children: l.jsx("span", { children: a }),
						})
					: l.jsx("span", { className: "loading loading-spinner loading-lg" }),
			}),
		});
	const {
		contacts: bc,
		groups: yc,
		channels: vc,
		localContacts: jc,
		contactGroups: Nc,
		templates: il,
		labels: pn,
		connectionState: C,
	} = e;
	return l.jsx(Pe, {
		children: l.jsxs("div", {
			className: "container mx-auto px-4 py-8 max-w-7xl",
			children: [
				l.jsxs("div", {
					className:
						"flex flex-col md:flex-row justify-between items-center mb-8 gap-4",
					children: [
						l.jsxs("div", {
							children: [
								l.jsxs("h1", {
									className:
										"text-3xl font-bold tracking-tight flex items-center gap-3",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-pen-to-square text-primary",
										}),
										"New Broadcast",
									],
								}),
								l.jsx("p", {
									className: "text-base-content/60 mt-1",
									children: "Compose and schedule your WhatsApp campaigns.",
								}),
							],
						}),
						(C == null ? void 0 : C.status) !== "connected"
							? l.jsxs("div", {
									role: "alert",
									className: "alert alert-warning max-w-md shadow-lg",
									children: [
										l.jsx("i", {
											className: "fa-solid fa-triangle-exclamation text-xl",
										}),
										l.jsxs("div", {
											children: [
												l.jsx("h3", {
													className: "font-bold",
													children: "Device Disconnected!",
												}),
												l.jsx("div", {
													className: "text-xs",
													children:
														"Messages will be queued until reconnection.",
												}),
											],
										}),
										l.jsxs(ue, {
											to: "/session",
											className: "btn btn-sm btn-ghost gap-2",
											children: [
												l.jsx("i", { className: "fa-solid fa-plug" }),
												"Connect",
											],
										}),
									],
								})
							: l.jsxs("div", {
									className:
										"badge badge-success gap-2 p-3 font-semibold text-white",
									children: [
										l.jsx("div", {
											className: "w-2 h-2 rounded-full bg-white animate-pulse",
										}),
										"Online",
									],
								}),
					],
				}),
				a &&
					l.jsx("div", {
						className: "alert alert-error mb-6",
						children: l.jsx("span", { children: a }),
					}),
				l.jsxs("div", {
					className: "grid grid-cols-1 lg:grid-cols-12 gap-8 items-start",
					children: [
						l.jsx("div", {
							className: "lg:col-span-7 xl:col-span-8 space-y-6",
							children: l.jsxs("form", {
								onSubmit: gc,
								children: [
									l.jsx("div", {
										className:
											"card bg-base-100 shadow-xl border border-base-200 card-hover animate-fade-in-up",
										children: l.jsxs("div", {
											className: "card-body",
											children: [
												l.jsxs("h2", {
													className:
														"card-title text-sm uppercase tracking-wide opacity-70 mb-4 flex items-center gap-2",
													children: [
														l.jsx("i", {
															className: "fa-solid fa-users text-primary",
														}),
														"1. Select Recipient",
													],
												}),
												l.jsx("div", {
													className:
														"grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-4",
													children: $0.map((y) =>
														l.jsxs(
															"button",
															{
																type: "button",
																onClick: () => {
																	i(y.id), r("");
																},
																className: `btn h-auto py-3 px-2 flex-col gap-2 relative min-h-[5rem] transition-all duration-200 ${n === y.id ? "btn-primary" : "btn-outline border-base-300 hover:bg-base-200 hover:border-base-300 text-base-content"}`,
																children: [
																	l.jsx("i", {
																		className: `${y.icon} text-xl`,
																	}),
																	l.jsx("span", {
																		className: "text-xs font-normal",
																		children: y.label,
																	}),
																	n === y.id &&
																		l.jsx("div", {
																			className:
																				"absolute top-2 right-2 text-primary-content",
																			children: l.jsx("i", {
																				className: "fa-solid fa-circle-check",
																			}),
																		}),
																],
															},
															y.id,
														),
													),
												}),
												l.jsx("div", {
													className:
														"mt-6 p-4 bg-base-200/50 rounded-lg overflow-visible",
													children: l.jsxs("div", {
														className: "relative min-h-[80px]",
														children: [
															n === "contact" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-user text-primary",
																					}),
																					"WhatsApp Contact",
																				],
																			}),
																		}),
																		l.jsxs("select", {
																			className:
																				"select select-bordered w-full",
																			value: c,
																			onChange: (y) => {
																				r(y.target.value),
																					u(
																						y.target.options[
																							y.target.selectedIndex
																						].dataset.name || "",
																					);
																			},
																			children: [
																				l.jsx("option", {
																					value: "",
																					children: "Select a contact...",
																				}),
																				bc.map((y) => {
																					const O =
																						y.name ||
																						y.notify ||
																						y.phoneNumber ||
																						(y.jid ? y.jid.split("@")[0] : "");
																					return l.jsx(
																						"option",
																						{
																							value: y.jid,
																							"data-name": O,
																							children: O,
																						},
																						y.jid,
																					);
																				}),
																			],
																		}),
																	],
																}),
															n === "group" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-users text-primary",
																					}),
																					"WhatsApp Group",
																				],
																			}),
																		}),
																		l.jsxs("select", {
																			className:
																				"select select-bordered w-full",
																			value: c,
																			onChange: (y) => {
																				r(y.target.value),
																					u(
																						y.target.options[
																							y.target.selectedIndex
																						].dataset.name || "",
																					);
																			},
																			children: [
																				l.jsx("option", {
																					value: "",
																					"data-name": "",
																					children: "Select a group...",
																				}),
																				yc.map((y) =>
																					l.jsx(
																						"option",
																						{
																							value: y.jid,
																							"data-name": y.name || y.subject,
																							children: y.name || y.subject,
																						},
																						y.jid,
																					),
																				),
																			],
																		}),
																	],
																}),
															n === "local_contact" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-address-book text-primary",
																					}),
																					"Local Contact",
																				],
																			}),
																		}),
																		l.jsxs("select", {
																			className:
																				"select select-bordered w-full",
																			value: c,
																			onChange: (y) => {
																				r(y.target.value),
																					u(
																						y.target.options[
																							y.target.selectedIndex
																						].dataset.name || "",
																					);
																			},
																			children: [
																				l.jsx("option", {
																					value: "",
																					"data-name": "",
																					children: "Select a contact...",
																				}),
																				jc.map((y) =>
																					l.jsxs(
																						"option",
																						{
																							value: y.phoneNumber,
																							"data-name": y.name,
																							children: [
																								y.name,
																								" (",
																								y.phoneNumber,
																								")",
																							],
																						},
																						y._id,
																					),
																				),
																			],
																		}),
																		l.jsx("div", {
																			className: "label",
																			children: l.jsxs(ue, {
																				to: "/contacts",
																				className:
																					"label-text-alt link link-primary gap-1",
																				children: [
																					l.jsx("i", {
																						className: "fa-solid fa-gear",
																					}),
																					"Manage Contacts",
																				],
																			}),
																		}),
																	],
																}),
															n === "contact_group" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-folder-open text-primary",
																					}),
																					"Local Group",
																				],
																			}),
																		}),
																		l.jsxs("select", {
																			className:
																				"select select-bordered w-full",
																			value: c,
																			onChange: (y) => {
																				r(y.target.value),
																					u(
																						y.target.options[
																							y.target.selectedIndex
																						].dataset.name || "",
																					);
																			},
																			children: [
																				l.jsx("option", {
																					value: "",
																					"data-name": "",
																					children: "Select a group...",
																				}),
																				Nc.map((y) =>
																					l.jsx(
																						"option",
																						{
																							value: `lg_${y.id}`,
																							"data-name": y.name,
																							children: y.name,
																						},
																						y.id,
																					),
																				),
																			],
																		}),
																	],
																}),
															n === "custom" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-phone text-primary",
																					}),
																					"Phone Number",
																				],
																			}),
																		}),
																		l.jsx("div", {
																			className: "flex gap-2",
																			children: l.jsx("div", {
																				className: "flex-1",
																				children: l.jsx("input", {
																					type: "tel",
																					ref: (y) => {
																						(Ya.current = y), y && fn();
																					},
																					className:
																						"input input-bordered w-full pl-10",
																					placeholder: "Enter phone number",
																					value: h,
																					onBlur: oa,
																					onChange: (y) => {
																						m(y.target.value), oa();
																					},
																				}),
																			}),
																		}),
																		l.jsxs("label", {
																			className: "label",
																			children: [
																				l.jsx("span", {
																					className:
																						"label-text-alt opacity-70 text-wrap text-center",
																					children:
																						"Select your country, then enter the number.",
																				}),
																				!N &&
																					h &&
																					l.jsx("span", {
																						className: "text-error text-xs",
																						children: "Invalid format",
																					}),
																			],
																		}),
																	],
																}),
															n === "channel" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-bullhorn text-primary",
																					}),
																					"Channel",
																				],
																			}),
																		}),
																		l.jsxs("select", {
																			className:
																				"select select-bordered w-full",
																			value: c,
																			onChange: (y) => {
																				r(y.target.value),
																					u(
																						y.target.options[
																							y.target.selectedIndex
																						].dataset.name || "",
																					);
																			},
																			children: [
																				l.jsx("option", {
																					value: "",
																					children: "Select a channel...",
																				}),
																				vc.map((y) =>
																					l.jsxs(
																						"option",
																						{
																							value: y.jid,
																							"data-name": y.name,
																							children: [
																								y.name,
																								y.subscriberCount
																									? ` (${new Intl.NumberFormat().format(y.subscriberCount)} subs)`
																									: "",
																							],
																						},
																						y.jid,
																					),
																				),
																			],
																		}),
																		l.jsxs("div", {
																			role: "alert",
																			className:
																				"alert alert-info mt-3 text-sm",
																			children: [
																				l.jsx("i", {
																					className: "fa-solid fa-circle-info",
																				}),
																				l.jsxs("div", {
																					children: [
																						l.jsx("span", {
																							className: "font-semibold",
																							children: "Channel Posting:",
																						}),
																						" ",
																						l.jsxs("span", {
																							children: [
																								"Channels accept ",
																								l.jsx("strong", {
																									children:
																										"text, image, video, audio, and albums",
																								}),
																								". Documents are not supported by WhatsApp channels.",
																							],
																						}),
																					],
																				}),
																			],
																		}),
																	],
																}),
															n === "jid" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsxs("div", {
																			role: "alert",
																			className:
																				"alert alert-error mb-3 text-sm",
																			children: [
																				l.jsx("i", {
																					className:
																						"fa-solid fa-skull-crossbones",
																				}),
																				l.jsxs("div", {
																					children: [
																						l.jsx("span", {
																							className: "font-bold",
																							children: "⚠️ Developers Only!",
																						}),
																						l.jsx("p", {
																							className: "text-xs mt-1",
																							children:
																								"This feature is for advanced users who understand WhatsApp JID formats. Incorrect JIDs may cause errors or unexpected behavior.",
																						}),
																					],
																				}),
																			],
																		}),
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-code text-primary",
																					}),
																					"Custom JID",
																				],
																			}),
																		}),
																		l.jsx("div", {
																			className: "flex gap-2",
																			children: l.jsx("input", {
																				type: "text",
																				className:
																					"input input-bordered w-full font-mono flex-1",
																				placeholder:
																					"e.g. 201000000000@s.whatsapp.net",
																				value: x,
																				onChange: (y) => g(y.target.value),
																			}),
																		}),
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text-alt opacity-70 text-wrap text-center",
																				children: [
																					"Valid formats: ",
																					l.jsx("code", {
																						className: "text-xs",
																						children: "number@s.whatsapp.net",
																					}),
																					", ",
																					l.jsx("code", {
																						className: "text-xs",
																						children: "groupid@g.us",
																					}),
																					", ",
																					l.jsx("code", {
																						className: "text-xs",
																						children: "newsletter@newsletter",
																					}),
																				],
																			}),
																		}),
																	],
																}),
															n === "status" &&
																l.jsxs("div", {
																	className: "alert alert-info gap-2",
																	children: [
																		l.jsx("i", {
																			className: "fa-solid fa-circle-info",
																		}),
																		"Selected: My Status",
																	],
																}),
															n === "label" &&
																l.jsxs("div", {
																	className: "form-control",
																	children: [
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text font-medium flex items-center gap-2",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-tag text-primary",
																					}),
																					"WhatsApp Label",
																				],
																			}),
																		}),
																		l.jsxs("select", {
																			className:
																				"select select-bordered w-full",
																			value: c,
																			onChange: (y) => r(y.target.value),
																			children: [
																				l.jsx("option", {
																					value: "",
																					children: "Select a label...",
																				}),
																				(pn || []).map((y) =>
																					l.jsx(
																						"option",
																						{ value: y.waId, children: y.name },
																						y.waId,
																					),
																				),
																			],
																		}),
																		rs.length > 0 &&
																			l.jsxs("div", {
																				className: "mt-3",
																				children: [
																					l.jsxs("p", {
																						className:
																							"text-xs text-base-content/60 mb-2",
																						children: [
																							l.jsx("i", {
																								className:
																									"fa-solid fa-users text-primary",
																							}),
																							" ",
																							rs.length,
																							" chats will receive this message (auto-campaign)",
																						],
																					}),
																					l.jsx("div", {
																						className:
																							"flex flex-wrap gap-1 max-h-24 overflow-y-auto",
																						children: rs.map((y) =>
																							l.jsx(
																								"span",
																								{
																									className:
																										"badge badge-sm badge-ghost",
																									children: y.name || y.jid,
																								},
																								y.jid,
																							),
																						),
																					}),
																				],
																			}),
																		c &&
																			rs.length === 0 &&
																			l.jsxs("p", {
																				className:
																					"text-xs text-base-content/50 mt-1",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-spinner fa-spin",
																					}),
																					" Loading chats...",
																				],
																			}),
																		l.jsxs("div", {
																			role: "alert",
																			className:
																				"alert alert-info mt-3 text-xs",
																			children: [
																				l.jsx("i", {
																					className:
																						"fa-solid fa-shield-halved",
																				}),
																				"Sending to a label auto-creates a campaign with random delays to reduce ban risk.",
																			],
																		}),
																	],
																}),
														],
													}),
												}),
											],
										}),
									}),
									l.jsx("div", {
										className:
											"card bg-base-100 shadow-xl border border-base-200 mt-6 card-hover animate-fade-in-up",
										children: l.jsxs("div", {
											className: "card-body",
											children: [
												l.jsxs("div", {
													className:
														"flex flex-col sm:flex-row justify-between items-center mb-4",
													children: [
														l.jsxs("h2", {
															className:
																"card-title text-sm uppercase tracking-wide opacity-70 flex items-center gap-2",
															children: [
																l.jsx("i", {
																	className: "fa-solid fa-message text-primary",
																}),
																"2. Message Content",
															],
														}),
														l.jsxs("div", {
															className: "dropdown dropdown-end",
															children: [
																l.jsxs("div", {
																	tabIndex: 0,
																	role: "button",
																	className: "btn btn-sm btn-ghost gap-2",
																	children: [
																		l.jsx("i", {
																			className: "fa-solid fa-file-lines",
																		}),
																		"Load Template",
																	],
																}),
																l.jsxs("ul", {
																	tabIndex: 0,
																	className:
																		"dropdown-content z-10 menu p-2 shadow-lg bg-base-100 rounded-box w-48 sm:w-64 max-h-60 overflow-y-auto border border-base-200",
																	children: [
																		il.length === 0
																			? l.jsx("li", {
																					children: l.jsx("a", {
																						className: "disabled opacity-50",
																						children: "No templates found",
																					}),
																				})
																			: il.map((y) =>
																					l.jsx(
																						"li",
																						{
																							children: l.jsxs("a", {
																								onClick: () => dc(y),
																								className: "gap-2",
																								children: [
																									l.jsx("i", {
																										className:
																											"fa-solid fa-file-alt text-primary",
																									}),
																									y.title,
																								],
																							}),
																						},
																						y._id,
																					),
																				),
																		l.jsx("div", { className: "divider my-1" }),
																		l.jsx("li", {
																			children: l.jsxs(ue, {
																				to: "/templates",
																				className:
																					"text-primary text-xs justify-center gap-1",
																				children: [
																					l.jsx("i", {
																						className: "fa-solid fa-gear",
																					}),
																					"Manage Templates",
																				],
																			}),
																		}),
																	],
																}),
															],
														}),
													],
												}),
												l.jsxs("div", {
													role: "tablist",
													className: "tabs tabs-boxed bg-base-200 p-1 mb-4",
													children: [
														l.jsxs("a", {
															role: "tab",
															className: `tab transition-all duration-300 gap-2 ${j === "text" ? "tab-active bg-white shadow-sm text-primary" : ""}`,
															onClick: () => mn("text"),
															children: [
																l.jsx("i", { className: "fa-solid fa-font" }),
																"Text",
															],
														}),
														l.jsxs("a", {
															role: "tab",
															className: `tab transition-all duration-300 gap-2 ${["image", "video", "audio", "document"].includes(j) ? "tab-active bg-white shadow-sm text-primary" : ""}`,
															onClick: () => mn("image"),
															children: [
																l.jsx("i", {
																	className: "fa-solid fa-photo-film",
																}),
																"Media",
															],
														}),
													],
												}),
												["image", "video", "audio", "document"].includes(j) &&
													l.jsxs("div", {
														className: "flex gap-2 mb-4 flex-wrap",
														children: [
															l.jsxs("button", {
																type: "button",
																className: `btn btn-sm gap-2 transition-all duration-200 ${j === "image" ? "btn-neutral" : "btn-ghost"}`,
																onClick: () => {
																	d("image"), mt();
																},
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-image",
																	}),
																	"Image",
																],
															}),
															l.jsxs("button", {
																type: "button",
																className: `btn btn-sm gap-2 transition-all duration-200 ${j === "video" ? "btn-neutral" : "btn-ghost"}`,
																onClick: () => {
																	d("video"), mt();
																},
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-video",
																	}),
																	"Video",
																],
															}),
															l.jsxs("button", {
																type: "button",
																className: `btn btn-sm gap-2 transition-all duration-200 ${j === "audio" ? "btn-neutral" : "btn-ghost"}`,
																onClick: () => {
																	d("audio"), mt();
																},
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-music",
																	}),
																	"Audio",
																],
															}),
															n !== "status" &&
																n !== "channel" &&
																l.jsxs("button", {
																	type: "button",
																	className: `btn btn-sm gap-2 transition-all duration-200 ${j === "document" ? "btn-neutral" : "btn-ghost"}`,
																	onClick: () => {
																		d("document"), mt();
																	},
																	children: [
																		l.jsx("i", {
																			className: "fa-solid fa-file-alt",
																		}),
																		"Document",
																	],
																}),
															n !== "status" &&
																l.jsxs("button", {
																	type: "button",
																	className: `btn btn-sm gap-2 transition-all duration-200 ${j === "album" ? "btn-neutral" : "btn-ghost"}`,
																	onClick: () => {
																		d("album"), mt();
																	},
																	children: [
																		l.jsx("i", {
																			className: "fa-solid fa-images",
																		}),
																		"Album",
																	],
																}),
														],
													}),
												l.jsx("div", {
													className: "relative min-h-[200px]",
													children:
														j === "text"
															? l.jsxs("div", {
																	children: [
																		l.jsx("textarea", {
																			className:
																				"textarea textarea-bordered w-full h-48 text-lg leading-relaxed",
																			placeholder: "Type your message here...",
																			value: p,
																			onChange: (y) => b(y.target.value),
																		}),
																		l.jsxs("div", {
																			className:
																				"flex justify-between items-center mt-2 px-1",
																			children: [
																				l.jsx("div", {
																					className: "tooltip",
																					"data-tip":
																						"Add bold: *text*, Italic: _text_, Mono: ```text```",
																					children: l.jsx("i", {
																						className:
																							"fa-solid fa-circle-question text-base-content/50 hover:text-primary cursor-help",
																					}),
																				}),
																				l.jsxs("span", {
																					className: "text-xs opacity-50",
																					children: [p.length, " chars"],
																				}),
																			],
																		}),
																	],
																})
															: l.jsxs("div", {
																	children: [
																		v.length > 0 &&
																			l.jsxs("div", {
																				className: "mb-4 space-y-2",
																				children: [
																					l.jsxs("div", {
																						className:
																							"flex items-center justify-between",
																						children: [
																							l.jsxs("span", {
																								className:
																									"text-sm font-medium flex items-center gap-2",
																								children: [
																									l.jsx("i", {
																										className:
																											"fa-solid fa-paperclip text-primary",
																									}),
																									"Attached Files (",
																									v.length,
																									")",
																								],
																							}),
																							l.jsxs("button", {
																								type: "button",
																								onClick: mt,
																								className:
																									"btn btn-ghost btn-xs text-error gap-1",
																								children: [
																									l.jsx("i", {
																										className:
																											"fa-solid fa-trash",
																									}),
																									"Clear All",
																								],
																							}),
																						],
																					}),
																					l.jsx("div", {
																						className: `grid gap-2 ${v.length > 1 ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4" : "grid-cols-1 max-w-28"}`,
																						children: v.map((y, O) =>
																							l.jsxs(
																								"div",
																								{
																									className: `relative group rounded-lg overflow-hidden bg-base-200 ${v.length > 1 ? "aspect-square" : ["image", "video"].includes(j) ? "aspect-video" : "aspect-square"}`,
																									children: [
																										j === "image" &&
																											l.jsx("img", {
																												src: y.preview,
																												className:
																													"w-full h-full object-cover cursor-pointer hover:opacity-90 transition-opacity",
																												onClick: () =>
																													os(y, "image"),
																											}),
																										j === "video" &&
																											l.jsxs("div", {
																												className:
																													"w-full h-full flex items-center justify-center bg-black relative cursor-pointer",
																												onClick: () =>
																													os(y, "video"),
																												children: [
																													l.jsx("video", {
																														src: y.preview,
																														className:
																															"w-full h-full object-contain",
																													}),
																													l.jsx("div", {
																														className:
																															"absolute inset-0 flex items-center justify-center bg-black/30 hover:bg-black/40 transition-colors",
																														children: l.jsx(
																															"i",
																															{
																																className:
																																	"fa-solid fa-play text-white text-2xl",
																															},
																														),
																													}),
																												],
																											}),
																										j === "audio" &&
																											l.jsxs("div", {
																												className:
																													"w-full h-full flex flex-col items-center justify-center p-2",
																												children: [
																													l.jsx("i", {
																														className:
																															"fa-solid fa-music text-3xl text-primary mb-2",
																													}),
																													l.jsx("span", {
																														className:
																															"text-xs text-center truncate w-full",
																														children:
																															y.file.name,
																													}),
																												],
																											}),
																										j === "document" &&
																											l.jsxs("div", {
																												className:
																													"w-full h-full flex flex-col items-center justify-center p-2",
																												children: [
																													l.jsx("i", {
																														className:
																															"fa-solid fa-file-alt text-3xl text-primary mb-2",
																													}),
																													l.jsx("span", {
																														className:
																															"text-xs text-center truncate w-full",
																														children:
																															y.file.name,
																													}),
																												],
																											}),
																										l.jsx("button", {
																											type: "button",
																											onClick: (B) => {
																												B.stopPropagation(),
																													uc(O);
																											},
																											className:
																												"absolute top-1 right-1 btn btn-circle btn-xs btn-error opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity",
																											children: l.jsx("i", {
																												className:
																													"fa-solid fa-xmark",
																											}),
																										}),
																									],
																								},
																								O,
																							),
																						),
																					}),
																				],
																			}),
																		l.jsxs("div", {
																			className:
																				"border-2 border-dashed border-base-300 rounded-xl p-6 text-center hover:border-primary hover:bg-base-200/30 transition-all cursor-pointer relative group",
																			children: [
																				l.jsx("input", {
																					type: "file",
																					className:
																						"absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10",
																					accept: hc,
																					onChange: fc,
																					multiple: !0,
																				}),
																				l.jsxs("div", {
																					className:
																						"flex flex-col items-center gap-2",
																					children: [
																						l.jsx("div", {
																							className:
																								"w-12 h-12 rounded-full bg-base-200 group-hover:bg-primary/10 group-hover:text-primary flex items-center justify-center transition-colors",
																							children: l.jsx("i", {
																								className:
																									"fa-solid fa-cloud-arrow-up text-2xl",
																							}),
																						}),
																						l.jsxs("p", {
																							className: "font-medium",
																							children: [
																								v.length === 0
																									? "Click to upload"
																									: "Add more",
																								" ",
																								j,
																								"s",
																							],
																						}),
																						l.jsx("p", {
																							className: "text-xs opacity-50",
																							children:
																								"You can select multiple files",
																						}),
																					],
																				}),
																			],
																		}),
																		["image", "video", "document"].includes(
																			j,
																		) &&
																			l.jsxs("div", {
																				className: "mt-4",
																				children: [
																					l.jsx("label", {
																						className: "label",
																						children: l.jsxs("span", {
																							className:
																								"label-text flex items-center gap-2",
																							children: [
																								l.jsx("i", {
																									className:
																										"fa-solid fa-closed-captioning text-base-content/50",
																								}),
																								"Caption",
																							],
																						}),
																					}),
																					l.jsx("textarea", {
																						className:
																							"textarea textarea-bordered w-full h-20",
																						placeholder: "Add a caption...",
																						value: T,
																						onChange: (y) => D(y.target.value),
																					}),
																				],
																			}),
																		j === "audio" &&
																			n !== "status" &&
																			l.jsx("div", {
																				className: "form-control mt-4",
																				children: l.jsxs("label", {
																					className:
																						"label cursor-pointer justify-start gap-3 p-3 border rounded-lg bg-base-100 w-fit",
																					children: [
																						l.jsx("input", {
																							type: "checkbox",
																							className:
																								"toggle toggle-success",
																							checked: L,
																							onChange: (y) =>
																								S(y.target.checked),
																						}),
																						l.jsxs("span", {
																							className:
																								"label-text flex items-center gap-2",
																							children: [
																								l.jsx("i", {
																									className:
																										"fa-solid fa-microphone",
																								}),
																								"Send as Voice Note",
																							],
																						}),
																					],
																				}),
																			}),
																		j === "audio" &&
																			n === "status" &&
																			l.jsxs("div", {
																				className: "alert alert-warning mt-4",
																				children: [
																					l.jsx("i", {
																						className: "fa-solid fa-microphone",
																					}),
																					l.jsxs("div", {
																						children: [
																							l.jsx("span", {
																								className: "font-semibold",
																								children:
																									"Status Audio Restrictions:",
																							}),
																							" ",
																							l.jsx("span", {
																								children:
																									"Audio will be sent as voice note. Maximum duration: 60 seconds.",
																							}),
																						],
																					}),
																				],
																			}),
																	],
																}),
												}),
											],
										}),
									}),
									l.jsx("div", {
										className:
											"card bg-base-100 shadow-xl mt-6 card-hover animate-fade-in-up",
										children: l.jsxs("div", {
											className: "card-body gap-4",
											children: [
												l.jsx("div", {
													className: "flex items-center justify-between",
													children: l.jsxs("label", {
														className: "label cursor-pointer p-0 gap-2",
														children: [
															l.jsx("input", {
																type: "checkbox",
																className: "toggle toggle-primary toggle-sm",
																checked: z,
																onChange: (y) => {
																	H(y.target.checked),
																		y.target.checked && !w && Y(W0());
																},
															}),
															l.jsxs("span", {
																className:
																	"font-semibold flex items-center gap-2",
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-clock",
																	}),
																	"Schedule Later",
																],
															}),
														],
													}),
												}),
												z &&
													l.jsxs("div", {
														className:
															"space-y-4 rounded-lg bg-base-200/50 p-4",
														children: [
															l.jsxs("div", {
																className: "form-control",
																children: [
																	l.jsx("label", {
																		className: "label",
																		children: l.jsxs("span", {
																			className:
																				"label-text text-xs uppercase font-bold opacity-70 flex items-center gap-2",
																			children: [
																				l.jsx("i", {
																					className: "fa-solid fa-calendar-day",
																				}),
																				"Start Time",
																			],
																		}),
																	}),
																	l.jsx("input", {
																		type: "datetime-local",
																		className: "input input-bordered w-full",
																		value: w,
																		min: F0(),
																		onChange: (y) => Y(y.target.value),
																	}),
																],
															}),
															l.jsxs("div", {
																className: "form-control",
																children: [
																	l.jsx("label", {
																		className: "label",
																		children: l.jsxs("span", {
																			className:
																				"label-text text-xs uppercase font-bold opacity-70 flex items-center gap-2",
																			children: [
																				l.jsx("i", {
																					className: "fa-solid fa-repeat",
																				}),
																				"Recurrence",
																			],
																		}),
																	}),
																	l.jsxs("select", {
																		className: "select select-bordered w-full",
																		value: q,
																		onChange: (y) => Q(y.target.value),
																		children: [
																			l.jsx("option", {
																				value: "",
																				children: "One-time only",
																			}),
																			l.jsx("option", {
																				value: "daily",
																				children: "Daily",
																			}),
																			l.jsx("option", {
																				value: "weekly",
																				children: "Weekly",
																			}),
																			l.jsx("option", {
																				value: "monthly",
																				children: "Monthly",
																			}),
																			l.jsx("option", {
																				value: "yearly",
																				children: "Yearly",
																			}),
																		],
																	}),
																	q &&
																		l.jsx("label", {
																			className: "label",
																			children: l.jsxs("span", {
																				className:
																					"label-text-alt text-info flex items-center gap-1",
																				children: [
																					l.jsx("i", {
																						className:
																							"fa-solid fa-circle-info",
																					}),
																					"Next run will be based on the start time interval.",
																				],
																			}),
																		}),
																],
															}),
														],
													}),
												l.jsx("div", { className: "divider my-0" }),
												l.jsx("button", {
													type: "submit",
													className:
														"btn btn-primary w-full shadow-lg h-12 text-lg gap-2 hover-lift",
													disabled: U || !xc,
													children: U
														? l.jsx("span", {
																className: "loading loading-spinner",
															})
														: l.jsxs("span", {
																className: "flex items-center gap-2",
																children: [
																	l.jsx("span", {
																		children: z
																			? "Schedule Message"
																			: "Send Now",
																	}),
																	l.jsx("i", {
																		className: "fa-solid fa-paper-plane",
																	}),
																],
															}),
												}),
											],
										}),
									}),
								],
							}),
						}),
						l.jsxs("div", {
							className:
								"lg:col-span-5 xl:col-span-4 sticky top-24 hidden lg:block",
							children: [
								l.jsxs("h2", {
									className:
										"text-sm uppercase tracking-wide opacity-70 mb-4 font-bold ml-1 flex items-center gap-2",
									children: [
										l.jsx("i", { className: "fa-solid fa-eye text-primary" }),
										"Live Preview",
									],
								}),
								l.jsx("div", {
									className:
										"mockup-phone rounded-xl! border-primary shadow-2xl",
									children: l.jsx("div", {
										className: "display h-full w-full",
										children: l.jsxs("div", {
											className:
												"artboard h-full artboard-demo phone-1 whatsapp-bg justify-start pt-12 px-2 relative overflow-hidden",
											children: [
												n !== "status" &&
													l.jsxs("div", {
														className:
															"absolute top-0 left-0 w-full bg-[#075e54] h-14 flex items-center px-3 gap-2 text-white z-10 shadow-md",
														children: [
															l.jsx("div", {
																className:
																	"w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-xs",
																children: l.jsx("i", {
																	className: `fa-solid ${["group", "contact_group"].includes(n) ? "fa-users" : n === "channel" ? "fa-bullhorn" : "fa-user"}`,
																}),
															}),
															l.jsxs("div", {
																className: "flex-1",
																children: [
																	l.jsx("div", {
																		className: "font-bold text-sm",
																		children: pc,
																	}),
																	l.jsx("div", {
																		className: "text-[10px] opacity-80",
																		children:
																			n === "channel"
																				? "12.5K followers"
																				: "Online",
																	}),
																],
															}),
															l.jsxs("div", {
																className: "flex gap-2 opacity-60 text-sm",
																children: [
																	l.jsx("i", {
																		className: "fa-solid fa-video",
																	}),
																	l.jsx("i", {
																		className: "fa-solid fa-phone",
																	}),
																],
															}),
														],
													}),
												n === "status" &&
													l.jsxs("div", {
														className:
															"absolute inset-0 z-20 bg-black flex flex-col items-center justify-center",
														children: [
															j === "text" &&
																l.jsx("div", {
																	className:
																		"w-full h-full flex items-center justify-center p-8 text-center bg-black",
																	children: l.jsx("div", {
																		className:
																			"font-sans text-xl font-bold text-white break-words",
																		children: p || "Type a status...",
																	}),
																}),
															j !== "text" &&
																v[0] &&
																l.jsxs("div", {
																	className:
																		"w-full h-full relative flex items-center justify-center bg-black",
																	children: [
																		j === "image" &&
																			l.jsx("img", {
																				src: v[0].preview,
																				className:
																					"w-full h-full object-contain",
																			}),
																		j === "video" &&
																			l.jsx("video", {
																				src: v[0].preview,
																				className:
																					"w-full h-full object-contain",
																			}),
																		T &&
																			l.jsx("div", {
																				className:
																					"absolute bottom-10 left-0 w-full p-2 text-center",
																				children: l.jsx("span", {
																					className:
																						"bg-black/50 text-white px-2 py-1 rounded text-sm",
																					children: T,
																				}),
																			}),
																	],
																}),
															j !== "text" &&
																v.length === 0 &&
																l.jsxs("div", {
																	className:
																		"text-white/50 flex flex-col items-center",
																	children: [
																		l.jsx("i", {
																			className:
																				"fa-solid fa-circle-notch fa-spin text-2xl mb-2",
																		}),
																		l.jsx("span", {
																			children: "Waiting for media...",
																		}),
																	],
																}),
														],
													}),
												n !== "status" &&
													l.jsxs("div", {
														className:
															"w-full flex-1 pt-2 flex flex-col gap-2 pb-4",
														children: [
															l.jsx("div", {
																className: "flex justify-center my-2",
																children: l.jsx("span", {
																	className:
																		"bg-[#e1f3fb] text-[10px] px-2 py-0.5 rounded shadow-sm text-gray-600",
																	children: "Today",
																}),
															}),
															mc
																? l.jsxs("div", {
																		className: "space-y-1",
																		children: [
																			j === "text" &&
																				l.jsx("div", {
																					className: "chat chat-end w-full",
																					children: l.jsxs("div", {
																						className:
																							"chat-bubble chat-bubble-success bg-[#d9fdd3] text-gray-800 shadow-sm max-w-[85%] break-words text-sm border border-black/5",
																						children: [
																							l.jsx("div", {
																								className:
																									"whitespace-pre-wrap",
																								children: p,
																							}),
																							l.jsxs("div", {
																								className:
																									"text-[9px] text-right mt-0.5 opacity-60 flex justify-end gap-1 items-center",
																								children: [
																									l.jsx("span", {
																										children:
																											new Date().toLocaleTimeString(
																												[],
																												{
																													hour: "2-digit",
																													minute: "2-digit",
																												},
																											),
																									}),
																									l.jsx("i", {
																										className:
																											"fa-solid fa-check-double text-blue-500",
																									}),
																								],
																							}),
																						],
																					}),
																				}),
																			j !== "text" &&
																				v.slice(0, 4).map((y, O) =>
																					l.jsx(
																						"div",
																						{
																							className: "chat chat-end w-full",
																							children: l.jsxs("div", {
																								className: `chat-bubble chat-bubble-success bg-[#d9fdd3] p-1 shadow-sm max-w-[75%] border border-black/5 flex flex-col gap-1 ${["image", "video"].includes(j) ? "w-full" : ""}`,
																								children: [
																									j === "image" &&
																										l.jsxs("div", {
																											className:
																												"relative cursor-pointer group",
																											onClick: () =>
																												os(y, "image"),
																											children: [
																												l.jsx("img", {
																													src: y.preview,
																													className:
																														"rounded max-h-48 w-full object-cover border border-black/5",
																												}),
																												l.jsx("div", {
																													className:
																														"absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors rounded",
																												}),
																											],
																										}),
																									j === "video" &&
																										l.jsxs("div", {
																											className:
																												"relative rounded overflow-hidden bg-black cursor-pointer group",
																											onClick: () =>
																												os(y, "video"),
																											children: [
																												l.jsx("div", {
																													className:
																														"w-full h-32 flex items-center justify-center bg-black/20",
																													children: l.jsx(
																														"video",
																														{
																															src: y.preview,
																															className:
																																"w-full h-full object-cover",
																														},
																													),
																												}),
																												l.jsx("div", {
																													className:
																														"absolute inset-0 flex items-center justify-center bg-black/30 group-hover:bg-black/40 transition-colors",
																													children: l.jsx("i", {
																														className:
																															"fa-solid fa-play text-white/80 text-xl",
																													}),
																												}),
																											],
																										}),
																									j === "audio" &&
																										l.jsxs("div", {
																											className:
																												"flex items-center gap-2 px-2 py-2 min-w-[200px]",
																											children: [
																												L
																													? l.jsx("div", {
																															className:
																																"w-10 h-10 rounded-full bg-[#25D366]/20 flex items-center justify-center text-[#25D366]",
																															children: l.jsx(
																																"i",
																																{
																																	className:
																																		"fa-solid fa-microphone",
																																},
																															),
																														})
																													: l.jsx("button", {
																															type: "button",
																															onClick: (B) => {
																																B.stopPropagation(),
																																	hn(y, O);
																															},
																															className:
																																"w-10 h-10 rounded-full bg-[#fbbc05]/20 flex items-center justify-center text-[#dfa500] hover:bg-[#fbbc05]/30 transition-colors cursor-pointer border-none",
																															children: l.jsx(
																																"i",
																																{
																																	className: `fa-solid ${M === O ? "fa-pause" : "fa-play"}`,
																																},
																															),
																														}),
																												l.jsxs("div", {
																													className: "flex-1",
																													children: [
																														l.jsxs("div", {
																															className:
																																"relative h-1 bg-gray-400/30 rounded-full w-full mb-1",
																															children: [
																																l.jsx("div", {
																																	className:
																																		"absolute top-0 left-0 h-full bg-[#25D366] rounded-full transition-all",
																																	style: {
																																		width: `${ne[O] || 0}%`,
																																	},
																																}),
																																L &&
																																	l.jsx(
																																		"button",
																																		{
																																			type: "button",
																																			onClick: (
																																				B,
																																			) => {
																																				B.stopPropagation(),
																																					hn(
																																						y,
																																						O,
																																					);
																																			},
																																			className:
																																				"absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#25D366] flex items-center justify-center cursor-pointer border-none shadow-sm",
																																			style: {
																																				left: `${ne[O] || 0}%`,
																																			},
																																			children:
																																				l.jsx(
																																					"i",
																																					{
																																						className: `fa-solid text-white text-[8px] ${M === O ? "fa-pause" : "fa-play"}`,
																																					},
																																				),
																																		},
																																	),
																															],
																														}),
																														l.jsxs("span", {
																															className:
																																"text-[10px] opacity-60 flex justify-between",
																															children: [
																																l.jsx("span", {
																																	children: L
																																		? "Voice Note"
																																		: y.file
																																				.name,
																																}),
																																l.jsx("span", {
																																	children:
																																		M === O
																																			? J0(
																																					fe[
																																						O
																																					] ||
																																						0,
																																				)
																																			: Df(
																																					y.file
																																						.size,
																																				),
																																}),
																															],
																														}),
																													],
																												}),
																											],
																										}),
																									j === "document" &&
																										l.jsxs("div", {
																											className:
																												"bg-white/40 p-3 rounded-lg flex items-center gap-3 min-w-[220px]",
																											children: [
																												l.jsx("div", {
																													className:
																														"w-10 h-10 flex items-center justify-center bg-white rounded-lg shadow-sm",
																													children: l.jsx("i", {
																														className: `fa-solid ${y.file.type.includes("pdf") ? "fa-file-pdf text-red-500" : "fa-file-word text-blue-500"} text-xl`,
																													}),
																												}),
																												l.jsxs("div", {
																													className:
																														"flex-1 min-w-0",
																													children: [
																														l.jsx("div", {
																															className:
																																"text-sm font-medium text-gray-800 truncate",
																															children:
																																y.file.name,
																														}),
																														l.jsxs("div", {
																															className:
																																"text-[10px] text-gray-500 flex items-center gap-1",
																															children: [
																																l.jsx("span", {
																																	children: Df(
																																		y.file.size,
																																	),
																																}),
																																l.jsx("span", {
																																	children: "•",
																																}),
																																l.jsx("span", {
																																	className:
																																		"uppercase",
																																	children:
																																		y.file.name
																																			.split(
																																				".",
																																			)
																																			.pop(),
																																}),
																															],
																														}),
																													],
																												}),
																											],
																										}),
																									T &&
																										[
																											"image",
																											"video",
																											"document",
																										].includes(j) &&
																										l.jsx("div", {
																											className:
																												"px-1 pb-1 pt-1",
																											children: l.jsx("div", {
																												className:
																													"text-sm text-gray-800 whitespace-pre-wrap break-words",
																												children: T,
																											}),
																										}),
																									l.jsxs("div", {
																										className: `text-[9px] text-right opacity-60 flex justify-end gap-1 items-center px-1 ${["image", "video"].includes(j) && !T ? "absolute bottom-2 right-2 text-white drop-shadow-md" : ""}`,
																										children: [
																											l.jsx("span", {
																												children:
																													new Date().toLocaleTimeString(
																														[],
																														{
																															hour: "2-digit",
																															minute: "2-digit",
																														},
																													),
																											}),
																											l.jsx("i", {
																												className: `fa-solid fa-check-double text-blue-500 ${["image", "video"].includes(j) && !T ? "text-white" : ""}`,
																											}),
																										],
																									}),
																								],
																							}),
																						},
																						O,
																					),
																				),
																			v.length > 4 &&
																				l.jsx("div", {
																					className: "chat chat-end w-full",
																					children: l.jsxs("div", {
																						className:
																							"chat-bubble bg-base-300 text-base-content/60 text-xs",
																						children: [
																							"+",
																							v.length - 4,
																							" more files",
																						],
																					}),
																				}),
																		],
																	})
																: l.jsx("div", {
																		className:
																			"flex-1 flex items-center justify-center text-gray-400 text-sm",
																		children: l.jsxs("div", {
																			className: "text-center opacity-50",
																			children: [
																				l.jsx("i", {
																					className:
																						"fa-solid fa-message text-2xl mb-2",
																				}),
																				l.jsx("p", {
																					children: "Start typing to preview",
																				}),
																			],
																		}),
																	}),
														],
													}),
											],
										}),
									}),
								}),
							],
						}),
					],
				}),
				k &&
					l.jsxs("div", {
						onKeyDown: (y) => y.key === "Escape" && V(null),
						style: {
							position: "fixed",
							top: 0,
							left: 0,
							right: 0,
							bottom: 0,
							zIndex: 9999,
							background: "#000",
							overflow: "hidden",
						},
						children: [
							l.jsx("button", {
								onClick: () => V(null),
								style: {
									position: "absolute",
									top: 16,
									right: 16,
									zIndex: 1e4,
									width: 40,
									height: 40,
									borderRadius: "50%",
									background: "rgba(255,255,255,0.1)",
									border: "none",
									cursor: "pointer",
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
								},
								children: l.jsx("i", {
									className: "fa-solid fa-xmark",
									style: { color: "#fff", fontSize: 20 },
								}),
							}),
							l.jsxs("div", {
								onClick: () => V(null),
								style: {
									position: "absolute",
									top: 0,
									left: 0,
									right: 0,
									bottom: 0,
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									padding: 20,
								},
								children: [
									k.type === "image" &&
										l.jsx("img", {
											src: k.src,
											onClick: (y) => y.stopPropagation(),
											style: {
												maxWidth: "100%",
												maxHeight: "100%",
												width: "auto",
												height: "auto",
												objectFit: "contain",
												display: "block",
											},
										}),
									k.type === "video" &&
										l.jsx("video", {
											src: k.src,
											controls: !0,
											autoPlay: !0,
											onClick: (y) => y.stopPropagation(),
											style: {
												maxWidth: "100%",
												maxHeight: "100%",
												width: "auto",
												height: "auto",
												objectFit: "contain",
												display: "block",
											},
										}),
								],
							}),
						],
					}),
			],
		}),
	});
}
function I0() {
	return l.jsx(kv, {
		children: l.jsxs(fv, {
			children: [
				l.jsx(Ue, { path: "/auth/login", element: l.jsx(Jv, {}) }),
				l.jsx(Ue, { path: "/", element: l.jsx(rj, {}) }),
				l.jsx(Ue, { path: "/calendar", element: l.jsx(hj, {}) }),
				l.jsx(Ue, { path: "/templates", element: l.jsx(bj, {}) }),
				l.jsx(Ue, { path: "/api-access", element: l.jsx(jj, {}) }),
				l.jsx(Ue, { path: "/session", element: l.jsx(g0, {}) }),
				l.jsx(Ue, { path: "/queue", element: l.jsx(w0, {}) }),
				l.jsx(Ue, { path: "/logs", element: l.jsx(D0, {}) }),
				l.jsx(Ue, { path: "/settings", element: l.jsx(U0, {}) }),
				l.jsx(Ue, { path: "/campaign", element: l.jsx(B0, {}) }),
				l.jsx(Ue, { path: "/templates-v2", element: l.jsx(H0, {}) }),
				l.jsx(Ue, {
					path: "/audit",
					element: l.jsx(uv, { to: "/logs", replace: !0 }),
				}),
				l.jsx(Ue, { path: "/scheduled", element: l.jsx(V0, {}) }),
				l.jsx(Ue, { path: "/contacts", element: l.jsx(Z0, {}) }),
				l.jsx(Ue, { path: "/compose", element: l.jsx(P0, {}) }),
				l.jsx(Ue, { path: "*", element: l.jsx(oj, {}) }),
			],
		}),
	});
}
fy.createRoot(document.getElementById("root")).render(
	l.jsx(f.StrictMode, { children: l.jsx(I0, {}) }),
);
