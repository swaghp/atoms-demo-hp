/**
 * 分享页模板：将后端返回的 JSX 代码 + 数据模型 SDK 注入固定模板，
 * 生成可在浏览器直接打开的完整 HTML。运行时由主站同源托管，vendor 使用绝对路径。
 */
export function renderAppPage(code: string, appId: string, hasDsl: boolean): string {
  const sdk = hasDsl
    ? `<script>
      window.AppDB = {
        async request(method, path, body) {
          const r = await fetch(path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined,
          });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
          return d;
        },
        list(table) {
          return this.request('GET', '/apps/${appId}/api/' + table).then((d) => d.rows);
        },
        create(table, row) {
          return this.request('POST', '/apps/${appId}/api/' + table, row).then((d) => d.row);
        },
        update(table, id, row) {
          return this.request('PATCH', '/apps/${appId}/api/' + table + '/' + id, row).then((d) => d.row);
        },
        remove(table, id) {
          return this.request('DELETE', '/apps/${appId}/api/' + table + '/' + id).then((d) => d.ok);
        },
      };
    </script>`
    : ''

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
    ${sdk}
    <div id="root"></div>
    <script src="/vendor/react.production.min.js"></script>
    <script src="/vendor/react-dom.production.min.js"></script>
    <script src="/vendor/babel.min.js"></script>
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
