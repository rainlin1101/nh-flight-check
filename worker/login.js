function escapeMarkup(value) {
  return value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function renderLogin(next, error = '') {
  const message = error ? `<p id="login-error" role="alert">${escapeMarkup(error)}</p>` : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f3f6fa">
  <title>Unlock · Pre check</title>
  <link rel="stylesheet" href="/access.css">
</head>
<body>
  <main class="login-card">
    <span class="lock-mark" aria-hidden="true"></span>
    <h1>Pre check</h1>
    <form action="/unlock" method="post">
      <input type="hidden" name="next" value="${escapeMarkup(next)}">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password"
             enterkeyhint="go" maxlength="128" required${error ? ' aria-describedby="login-error"' : ''}>
      ${message}
      <button type="submit">Unlock</button>
    </form>
  </main>
</body>
</html>`;
}
