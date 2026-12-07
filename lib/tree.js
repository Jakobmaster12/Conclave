// Rendert die Pool-Knoten als lesbaren Baum (Pentesting Task Tree).

const MARK = { pending: '·', active: '>', done: '✓', needs_approval: '⏸', error: '×' };

function render(nodes) {
  const byParent = {};
  for (const n of nodes) (byParent[n.parent || 'root'] ||= []).push(n);

  const lines = [];
  function walk(parentId, depth) {
    for (const n of byParent[parentId] || []) {
      lines.push(`${'  '.repeat(depth)}${MARK[n.status] || '·'} ${n.label}`);
      walk(n.id, depth + 1);
    }
  }
  walk('root', 0);
  return lines.join('\n');
}

module.exports = { render };
