var _diagMsgs = [];
var _diagStart = Date.now();

function _diag(msg) {
  var line = '[' + (Date.now() - _diagStart) + 'ms] ' + msg;
  _diagMsgs.push(line);
  try {
    console.log('[nienie]', line);
  } catch (_) {}
  try {
    if (typeof wx !== 'undefined' && wx.setStorageSync) {
      wx.setStorageSync('nienie_boot_diag', _diagMsgs.slice(-24).join('\n'));
    }
  } catch (_) {}
}

if (typeof GameGlobal !== 'undefined') {
  GameGlobal.__nienieDiag = _diag;
  GameGlobal.onError = function (msg) {
    _diag('onError:' + msg);
  };
  GameGlobal.onUnhandledRejection = function (ev) {
    _diag('unhandledRejection:' + ((ev && ev.reason) || ev));
  };
}

_diag('game.js start');

// Ensure audio plays cleanly on iPhone even when the hardware silent switch is toggled!
try {
  if (typeof wx !== 'undefined' && wx.setInnerAudioOption) {
    wx.setInnerAudioOption({
      obeyMuteSwitch: false,
      mixWithOther: true,
    });
    _diag('innerAudioOption obeyMuteSwitch=false ok');
  }
} catch (e) {
  _diag('innerAudioOption warn:' + e);
}

// Enable WeChat share menu right at boot
try {
  if (typeof wx !== 'undefined' && wx.showShareMenu) {
    wx.showShareMenu({
      withShareTicket: true,
      menus: ['shareAppMessage', 'shareTimeline'],
    });
  }
  if (typeof wx !== 'undefined' && wx.onShareAppMessage) {
    wx.onShareAppMessage(function () {
      return {
        title: '捏捏烘焙坊 · 咔嚓捏碎脆皮果冻超解压！',
      };
    });
  }
} catch (e) {
  _diag('shareMenu warn:' + e);
}

try {
  require('./wx-three-adapter.js');
  _diag('wx-three-adapter ok');
} catch (e) {
  _diag('wx-three-adapter failed:' + e);
}

try {
  require('./game-bundle.js');
  _diag('game-bundle loaded');
} catch (e) {
  _diag('game-bundle failed:' + (e && e.stack ? e.stack : e));
}

try {
  setTimeout(function () {
    if (typeof GameGlobal !== 'undefined' && !GameGlobal.__nienieRendered) {
      _diag('5s timeout: first frame not rendered');
    }
  }, 5000);
} catch (_) {}
