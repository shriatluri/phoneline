// Renders the team directory page. `client` is from client/sdk.js.

function escape(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

export async function renderUsersPage(client, page = 1) {
  const { users, total } = await client.listUsers(page);
  const rows = users
    .map((u) => `<li><a href="/people/${u.id}">${escape(u.name)}</a> <small>${escape(u.team)}</small></li>`)
    .join("\n");
  return `<h1>Team directory (${total})</h1>\n<ul>\n${rows}\n</ul>`;
}
