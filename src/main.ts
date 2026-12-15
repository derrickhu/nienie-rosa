import './ui/styles.css';
import { getMainCanvas, shouldUseCanvasUI } from './platform/wxRuntime';
import { SquishyWorkshopApp } from './workshop/SquishyWorkshopApp';
import { WorkshopUI } from './ui/WorkshopUI';
import { WeChatCanvasUI } from './ui/WeChatCanvasUI';
import { LookDevPanel } from './ui/LookDevPanel';

const canvas = getMainCanvas();
const useCanvasUI = shouldUseCanvasUI();

if (useCanvasUI) {
  const uiRoot = document.getElementById('ui-root');
  if (uiRoot) uiRoot.style.display = 'none';
  const app = new SquishyWorkshopApp(canvas);
  const wxUI = new WeChatCanvasUI(app);
  app.attachCanvasUI(wxUI);
  (window as unknown as { __squishyApp?: SquishyWorkshopApp }).__squishyApp = app;
} else {
  const uiRoot = document.getElementById('ui-root') as HTMLElement;
  let ui: WorkshopUI | null = null;
  const app = new SquishyWorkshopApp(canvas, (snapshot) => {
    ui?.render(snapshot);
  });
  const lookDev = new LookDevPanel(app);
  app.bindLookDevHooks(
    (open) => lookDev.setVisible(open),
    () => lookDev.refresh(),
  );
  ui = new WorkshopUI(uiRoot, app);
  ui.render(app.getSnapshot());
  (window as unknown as { __squishyApp?: SquishyWorkshopApp }).__squishyApp = app;
}
