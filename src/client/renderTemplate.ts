/**
 * 将后端返回的 JSX 代码注入固定模板，生成可在 iframe 中渲染的完整 HTML。
 */
export function renderTemplate(code: string): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      html, body, #root { height: 100%; margin: 0; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
          "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
      }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script src="${window.location.origin}/vendor/react.production.min.js"></script>
    <script src="${window.location.origin}/vendor/react-dom.production.min.js"></script>
    <script src="${window.location.origin}/vendor/babel.min.js"></script>
    <script type="text/babel">
${code}
    </script>
    <script>
      window.addEventListener('error', function (e) {
        var el = document.createElement('pre');
        el.style.cssText =
          'position:fixed;inset:0;margin:0;padding:16px;background:#1e1e2e;color:#f38ba8;' +
          'white-space:pre-wrap;font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;' +
          'z-index:99999;overflow:auto;';
        el.textContent = '渲染出错：\\n' + (e.message || '未知错误');
        document.body.appendChild(el);
      });
    </script>
  </body>
</html>`
}
