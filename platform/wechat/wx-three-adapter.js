/**
 * Minimal, zero-bloat WeChat MiniGame -> Three.js WebGL2 adapter.
 *
 * Key guarantees for Three.js 0.174 on iOS/Android WeChat & DevTools simulator:
 * - First `wx.createCanvas()` becomes `GameGlobal.__mainCanvas` (on-screen WebGL canvas)
 * - Real constructor binding (`HTMLCanvasElement = mainCanvas.constructor`,
 *   `HTMLImageElement = wx.createImage().constructor`) so Three.js `instanceof` texture checks pass!
 * - `document.createElement` & `document.createElementNS` return shimmed canvas/image objects
 * - Safe stubs for `window`, `self`, `performance`, `Intl`, `addEventListener`, `navigator`
 */
(function installWxThreeAdapter() {
  if (typeof wx === 'undefined' || typeof wx.createCanvas !== 'function') {
    return;
  }

  var g = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
  var info = (wx.getWindowInfo && wx.getWindowInfo()) || (wx.getSystemInfoSync && wx.getSystemInfoSync()) || {};
  var winW = info.windowWidth || info.screenWidth || 390;
  var winH = info.windowHeight || info.screenHeight || 844;
  var dpr = Math.min(info.pixelRatio || 2, 2);

  function noop() {}

  function patchCanvas(cv, isMain) {
    if (!cv) return cv;
    if (!cv.style) {
      cv.style = { width: winW + 'px', height: winH + 'px' };
    }
    if (typeof cv.addEventListener !== 'function') cv.addEventListener = noop;
    if (typeof cv.removeEventListener !== 'function') cv.removeEventListener = noop;
    if (typeof cv.setPointerCapture !== 'function') cv.setPointerCapture = noop;
    if (typeof cv.releasePointerCapture !== 'function') cv.releasePointerCapture = noop;
    if (typeof cv.getBoundingClientRect !== 'function') {
      cv.getBoundingClientRect = function () {
        return { left: 0, top: 0, width: winW, height: winH, right: winW, bottom: winH };
      };
    }
    if (isMain) {
      cv.width = Math.round(winW * dpr);
      cv.height = Math.round(winH * dpr);
      try {
        cv.clientWidth = winW;
        cv.clientHeight = winH;
      } catch (_) {}
    }
    return cv;
  }

  // First wx.createCanvas() is the unique on-screen primary WebGL canvas
  var mainCanvas = g.__mainCanvas || wx.createCanvas();
  patchCanvas(mainCanvas, true);
  g.__mainCanvas = mainCanvas;

  // Bind REAL host constructors so Three.js `instanceof HTMLImageElement / HTMLCanvasElement` is true!
  var probeImg = wx.createImage();
  var RealCanvasCtor = mainCanvas && mainCanvas.constructor ? mainCanvas.constructor : function HTMLCanvasElement() {};
  var RealImageCtor = probeImg && probeImg.constructor ? probeImg.constructor : function HTMLImageElement() {};

  function ImageWrapper() {
    var img = wx.createImage();
    var listeners = { load: [], error: [] };

    function dispatch(type, ev) {
      var arr = listeners[type];
      if (!arr || arr.length === 0) return;
      var copy = arr.slice();
      for (var i = 0; i < copy.length; i++) {
        try {
          copy[i].call(img, ev || { type: type, target: img });
        } catch (err) {
          console.error('[wx-adapter] img listener error:', err);
        }
      }
    }

    var userOnLoad = null;
    var userOnError = null;
    img.onload = function (ev) {
      if (typeof userOnLoad === 'function') userOnLoad.call(img, ev);
      dispatch('load', ev);
    };
    img.onerror = function (ev) {
      if (typeof userOnError === 'function') userOnError.call(img, ev);
      dispatch('error', ev);
    };

    img.addEventListener = function (type, fn) {
      if (typeof fn !== 'function') return;
      if (listeners[type] && listeners[type].indexOf(fn) === -1) {
        listeners[type].push(fn);
      }
    };
    img.removeEventListener = function (type, fn) {
      if (!listeners[type]) return;
      var idx = listeners[type].indexOf(fn);
      if (idx !== -1) listeners[type].splice(idx, 1);
    };
    return img;
  }

  // Pure-JS UTF-8 TextDecoder polyfill for Three.js GLTFLoader.parse() on WeChat JSC
  function TextDecoderShim() {}
  TextDecoderShim.prototype.decode = function (input) {
    if (!input) return '';
    var bytes =
      input instanceof Uint8Array
        ? input
        : input instanceof ArrayBuffer
          ? new Uint8Array(input)
          : new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength || 0);
    var out = '';
    var i = 0;
    var len = bytes.length;
    while (i < len) {
      var c = bytes[i++];
      if (c < 128) {
        out += String.fromCharCode(c);
      } else if (c >= 192 && c < 224) {
        var c2 = bytes[i++];
        out += String.fromCharCode(((c & 31) << 6) | (c2 & 63));
      } else if (c >= 224 && c < 240) {
        var c2b = bytes[i++];
        var c3b = bytes[i++];
        out += String.fromCharCode(((c & 15) << 12) | ((c2b & 63) << 6) | (c3b & 63));
      } else {
        var c2c = bytes[i++];
        var c3c = bytes[i++];
        var c4c = bytes[i++];
        var cp = (((c & 7) << 18) | ((c2c & 63) << 12) | ((c3c & 63) << 6) | (c4c & 63)) - 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return out;
  };

  // Blob + URL.createObjectURL polyfill so GLTFLoader embedded JPEG/PNG textures decode natively via wx.createImage()!
  function BlobShim(parts, opts) {
    this._parts = parts || [];
    this.type = (opts && opts.type) || 'application/octet-stream';
  }

  var blobSeq = 0;
  function toArrayBuffer(part) {
    if (part instanceof ArrayBuffer) return part;
    if (ArrayBuffer.isView(part)) {
      return part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength);
    }
    return new ArrayBuffer(0);
  }

  var URLShim = {
    createObjectURL: function (blob) {
      var part = blob && blob._parts && blob._parts[0];
      var ab = toArrayBuffer(part);
      var mime = (blob && blob.type) || 'image/jpeg';
      var ext = mime.indexOf('png') !== -1 ? 'png' : 'jpg';
      blobSeq++;
      try {
        var fs = wx.getFileSystemManager && wx.getFileSystemManager();
        var baseDir = wx.env && wx.env.USER_DATA_PATH;
        if (fs && baseDir) {
          var filePath = baseDir + '/_glb_tex_' + blobSeq + '.' + ext;
          fs.writeFileSync(filePath, ab);
          return filePath;
        }
      } catch (err) {
        console.warn('[wx-adapter] writeFileSync fallback to base64:', err);
      }
      if (typeof wx.arrayBufferToBase64 === 'function') {
        return 'data:' + mime + ';base64,' + wx.arrayBufferToBase64(ab);
      }
      return '';
    },
    revokeObjectURL: function (_url) {
      // Keep tiny temp files until next session overwrite to avoid racing GPU texture upload
    },
  };

  function createElementShim(tag) {
    var t = String(tag || '').toLowerCase();
    if (t === 'canvas') {
      return patchCanvas(wx.createCanvas(), false);
    }
    if (t === 'img' || t === 'image') {
      return ImageWrapper();
    }
    return {
      style: {},
      addEventListener: noop,
      removeEventListener: noop,
      appendChild: noop,
      removeChild: noop,
      setAttribute: noop,
    };
  }

  var docShim = {
    createElement: createElementShim,
    createElementNS: function (_ns, tag) {
      return createElementShim(tag);
    },
    getElementById: function () {
      return mainCanvas;
    },
    body: { appendChild: noop, removeChild: noop, style: {} },
    documentElement: { style: {} },
    addEventListener: noop,
    removeEventListener: noop,
    hidden: false,
    visibilityState: 'visible',
  };

  // Populate globals cleanly without clobbering read-only native host properties
  function setGlobal(key, val) {
    try {
      if (typeof g[key] === 'undefined') g[key] = val;
    } catch (_) {}
    try {
      if (typeof globalThis !== 'undefined' && typeof globalThis[key] === 'undefined') {
        globalThis[key] = val;
      }
    } catch (_) {}
  }

  setGlobal('window', g);
  setGlobal('self', g);
  setGlobal('document', docShim);
  setGlobal('HTMLCanvasElement', RealCanvasCtor);
  setGlobal('HTMLImageElement', RealImageCtor);
  setGlobal('Image', ImageWrapper);
  setGlobal('innerWidth', winW);
  setGlobal('innerHeight', winH);
  setGlobal('devicePixelRatio', dpr);
  setGlobal('addEventListener', noop);
  setGlobal('removeEventListener', noop);
  setGlobal('navigator', { userAgent: 'WeChatMiniGame', platform: info.platform || 'wechat' });
  setGlobal('Intl', {});
  setGlobal('TextDecoder', TextDecoderShim);
  setGlobal('Blob', BlobShim);
  setGlobal('URL', URLShim);
  setGlobal('webkitURL', URLShim);

  if (typeof g.performance === 'undefined' || typeof g.performance.now !== 'function') {
    var startTs = Date.now();
    setGlobal('performance', {
      now: function () {
        return Date.now() - startTs;
      },
    });
  }
})();
