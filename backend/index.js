const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// ── Identity (fill in your real details before submitting) ──
const USER_ID = "kinjalgupta_06082004";          // e.g. "rahulsharma_15032003"
const EMAIL_ID = "kg3148@srmist.edu.in";     // your college email
const COLLEGE_ROLL = "RA2311003030201";         // your roll number

// ── Validation ──────────────────────────────────────────────
const VALID_EDGE = /^[A-Z]->[A-Z]$/;

function parseEntry(raw) {
  const entry = raw.trim();
  if (!entry) return { valid: false, reason: 'empty' };
  if (!VALID_EDGE.test(entry)) return { valid: false, reason: 'format' };
  if (entry[0] === entry[3]) return { valid: false, reason: 'self-loop' };
  return { valid: true, parent: entry[0], child: entry[3], raw: entry };
}

// ── Cycle detection (DFS) ────────────────────────────────────
function hasCycle(adjList) {
  const visited = new Set();
  const stack = new Set();

  function dfs(node) {
    visited.add(node);
    stack.add(node);
    for (const child of (adjList[node] || [])) {
      if (!visited.has(child)) {
        if (dfs(child)) return true;
      } else if (stack.has(child)) {
        return true;
      }
    }
    stack.delete(node);
    return false;
  }

  for (const node of Object.keys(adjList)) {
    if (!visited.has(node) && dfs(node)) return true;
  }
  return false;
}

// ── Build nested tree object ─────────────────────────────────
function buildTree(root, adjList) {
  const obj = {};
  const children = adjList[root] || [];
  for (const child of children) {
    obj[child] = buildTree(child, adjList);
  }
  return obj;
}

// ── Depth (longest root-to-leaf node count) ──────────────────
function calcDepth(root, adjList) {
  const children = adjList[root] || [];
  if (children.length === 0) return 1;
  return 1 + Math.max(...children.map(c => calcDepth(c, adjList)));
}

// ── Main processing ──────────────────────────────────────────
app.post('/bfhl', (req, res) => {
  const { data } = req.body;

  if (!Array.isArray(data)) {
    return res.status(400).json({ error: 'data must be an array' });
  }

  const invalidEntries = [];
  const duplicateEdges = [];
  const seenEdges = new Set();
  const validEdges = []; // [{parent, child}]

  for (const raw of data) {
    const parsed = parseEntry(String(raw));
    if (!parsed.valid) {
      invalidEntries.push(raw.trim !== undefined ? raw.trim() : raw);
      continue;
    }
    const key = `${parsed.parent}->${parsed.child}`;
    if (seenEdges.has(key)) {
      if (!duplicateEdges.includes(key)) duplicateEdges.push(key);
    } else {
      seenEdges.add(key);
      validEdges.push({ parent: parsed.parent, child: parsed.child });
    }
  }

  // Build adjacency list (first-parent-wins for multi-parent)
  const adjList = {};   // parent -> [children]
  const parentOf = {};  // child -> parent (first encountered)

  for (const { parent, child } of validEdges) {
    // Multi-parent: skip if child already has a parent
    if (parentOf[child] !== undefined) continue;
    parentOf[child] = parent;
    if (!adjList[parent]) adjList[parent] = [];
    adjList[parent].push(child);
  }

  // Collect all nodes
  const allNodes = new Set();
  for (const { parent, child } of validEdges) {
    allNodes.add(parent);
    allNodes.add(child);
  }

  // Find roots per connected component (BFS/union-find style)
  // A root is a node that never appears as a child (after multi-parent resolution)
  const childNodes = new Set(Object.keys(parentOf));

  // Find components using Union-Find
  const uf = {};
  function find(x) {
    if (uf[x] === undefined) uf[x] = x;
    if (uf[x] !== x) uf[x] = find(uf[x]);
    return uf[x];
  }
  function union(a, b) {
    uf[find(a)] = find(b);
  }

  for (const { parent, child } of validEdges) {
    union(parent, child);
  }

  // Group nodes by component
  const components = {};
  for (const node of allNodes) {
    const rep = find(node);
    if (!components[rep]) components[rep] = new Set();
    components[rep].add(node);
  }

  const hierarchies = [];

  for (const comp of Object.values(components)) {
    const compNodes = [...comp];

    // Build sub-adjList for this component
    const subAdj = {};
    for (const node of compNodes) {
      if (adjList[node]) subAdj[node] = [...adjList[node]];
    }

    // Find root candidates: nodes in this component not appearing as children
    const compChildNodes = new Set(
      compNodes.filter(n => childNodes.has(n))
    );
    const roots = compNodes.filter(n => !compChildNodes.has(n)).sort();

    const cyclic = hasCycle(subAdj);

    if (cyclic) {
      // Use lex-smallest node as root label
      const root = [...compNodes].sort()[0];
      hierarchies.push({ root, tree: {}, has_cycle: true });
    } else {
      // There may be multiple roots in one "component" if edges are disjoint
      // Actually with union-find they're connected — handle multiple roots
      for (const root of roots) {
        const tree = {};
        tree[root] = buildTree(root, subAdj);
        const depth = calcDepth(root, subAdj);
        hierarchies.push({ root, tree, depth });
      }
    }
  }

  // Sort hierarchies: cycles last, then by root lex
  hierarchies.sort((a, b) => {
    if (a.has_cycle && !b.has_cycle) return 1;
    if (!a.has_cycle && b.has_cycle) return -1;
    return a.root.localeCompare(b.root);
  });

  // Summary
  const nonCyclic = hierarchies.filter(h => !h.has_cycle);
  const cycleCount = hierarchies.filter(h => h.has_cycle).length;

  let largestRoot = '';
  let maxDepth = -1;
  for (const h of nonCyclic) {
    if (h.depth > maxDepth || (h.depth === maxDepth && h.root < largestRoot)) {
      maxDepth = h.depth;
      largestRoot = h.root;
    }
  }

  res.json({
    user_id: USER_ID,
    email_id: EMAIL_ID,
    college_roll_number: COLLEGE_ROLL,
    hierarchies,
    invalid_entries: invalidEntries,
    duplicate_edges: duplicateEdges,
    summary: {
      total_trees: nonCyclic.length,
      total_cycles: cycleCount,
      largest_tree_root: largestRoot,
    },
  });
});

// Health check
app.get('/', (req, res) => res.json({ status: 'ok', route: 'POST /bfhl' }));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`BFHL API running on port ${PORT}`));