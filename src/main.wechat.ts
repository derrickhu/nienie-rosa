import { getMainCanvas } from './platform/wxRuntime';
import { SquishyWorkshopApp } from './workshop/SquishyWorkshopApp';
import { WeChatCanvasUI } from './ui/WeChatCanvasUI';

/**
 * Pure WeChat MiniGame entry point — zero HTML/CSS/DOM/Tweakpane dependencies!
 * Renders both the photorealistic 3D WebGL squishy & the crisp Canvas2D bakery HUD
 * directly onto `wx.createCanvas()`.
 */
const canvas = getMainCanvas();
const app = new SquishyWorkshopApp(canvas);
const wxUI = new WeChatCanvasUI(app);
app.attachCanvasUI(wxUI);

const g = globalThis as unknown as { GameGlobal?: Record<string, unknown> };
if (g.GameGlobal) {
  g.GameGlobal.__squishyApp = app;
}
