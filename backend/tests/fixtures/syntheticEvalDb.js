/**
 * Isolated in-memory DB adapter backed by backend/data/ownly_phase4_8/fixtures/*.json.
 * Never connects to production PostgreSQL.
 */

const fs = require('fs');
const path = require('path');

const FIXTURES_DIR = path.resolve(__dirname, '../../data/ownly_phase4_8/fixtures');

function loadJson(name) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

function createSyntheticEvalDb() {
  const properties = loadJson('synthetic_properties.json');
  const investors = loadJson('synthetic_investors.json');
  const builders = loadJson('synthetic_builders.json');
  const transactions = loadJson('synthetic_transactions.json');
  const rentalDistributions = loadJson('synthetic_rental_income.json');
  const milestones = loadJson('synthetic_project_milestones.json');

  const users = [
    ...investors.map(inv => ({
      id: inv.id,
      fname: inv.fname,
      lname: inv.lname,
      role: 'INVESTOR',
      password: '$2b$10$SYNTHETIC_HASH_NEVER_EXPOSE',
      kyc_status: inv.kyc_status,
      kyc_rejection_reason: null,
      id_proof_type: inv.id_proof_type,
      id_proof_number: 'SYNTH1234X',
      id_proof_image: 'data:image/png;base64,SYNTH',
      selfie_image: 'data:image/png;base64,SYNTH',
      wallet_status: inv.wallet_status,
      wallet_address: inv.wallet_address,
      created_at: '2026-01-10',
    })),
    ...builders.map(b => ({
      id: b.builder_id,
      fname: 'Synthetic',
      lname: 'Builder',
      role: 'BUILDER',
      company_name: b.company_name,
      builder_status: b.builder_status,
      rera_number: b.rera_number,
      gst_number: '27SYNTHGST9999Z1',
      website: b.website,
      portfolio_url: b.portfolio_url,
      created_at: '2026-01-05',
    })),
  ];

  const investments = [];
  let invId = 1;
  for (const inv of investors) {
    for (const h of inv.holdings || []) {
      const p = properties.find(x => x.id === h.property_id);
      if (!p) continue;
      investments.push({
        id: invId++,
        user_id: inv.id,
        property_id: h.property_id,
        tokens_owned: h.tokens_owned,
        invested_amount: String(h.invested_amount),
        transaction_hash: h.transaction_hash,
        created_at: '2026-03-10',
        title: p.title,
        location: p.location,
        property_type: p.property_type,
        property_status: p.status,
        token_price: String(p.token_price),
        total_tokens: p.total_tokens,
        funding_percentage: String(p.funding_percentage),
        current_valuation: String(p.current_valuation),
        gross_yield: String(p.gross_yield),
        net_yield: String(p.net_yield),
        predicted_roi: String(p.predicted_roi),
      });
    }
  }

  const builderProjects = [];
  for (const b of builders) {
    for (const proj of b.projects || []) {
      builderProjects.push({
        ...proj,
        builder_id: b.builder_id,
        company_name: b.company_name,
        builder_status: b.builder_status,
        rera_number: b.rera_number,
        website: b.website,
        rejection_reason: null,
        created_at: '2026-02-01',
      });
    }
  }

  const projectUpdates = [
    {
      id: 9101,
      project_id: 7001,
      author: 'Horizon BuildTech Pvt Ltd',
      title: 'Plinth Inspection Completed',
      description: 'Ground podium slab curing completed.',
      photos_count: 2,
      created_at: '2026-07-30',
    },
  ];

  const projectDocuments = [
    { id: 9201, project_id: 7001, document_type: 'RERA_CERT', uploaded_at: '2026-02-02' },
    { id: 9202, project_id: 7003, document_type: 'LAYOUT', uploaded_at: '2026-03-02' },
  ];

  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();

      // Property queries
      if (s.includes('FROM rental_distributions')) {
        return { rows: rentalDistributions.filter(d => d.property_id === Number(params[0])) };
      }
      if (s.includes('FROM properties p') && s.includes('WHERE p.id = $1')) {
        const match = properties.find(p => p.id === Number(params[0]));
        return { rows: match ? [match] : [] };
      }
      if (s.includes('FROM properties p') && s.includes('WHERE LOWER(p.title) LIKE LOWER($1)')) {
        const needle = String(params[0] || '').replace(/%/g, '').toLowerCase();
        return { rows: properties.filter(p => p.title.toLowerCase().includes(needle)) };
      }
      if (s.includes('FROM properties p')) {
        let out = [...properties];
        // Match parameterized filters in exact SQL order
        const argMatches = [...s.matchAll(/(p\.title ILIKE|p\.location ILIKE|p\.property_type ILIKE|p\.status =|pf\.property_price >=|pf\.property_price <=|pf\.net_yield >=|LIMIT) \$(\d+)/g)];
        for (const m of argMatches) {
          const op = m[1];
          const val = params[Number(m[2]) - 1];
          const needle = String(val || '').replace(/%/g, '').toLowerCase();
          if (op === 'p.title ILIKE') {
            out = out.filter(r =>
              (r.title || '').toLowerCase().includes(needle) ||
              (r.location || '').toLowerCase().includes(needle) ||
              (r.developer || '').toLowerCase().includes(needle)
            );
          } else if (op === 'p.location ILIKE') {
            out = out.filter(r => (r.location || '').toLowerCase().includes(needle));
          } else if (op === 'p.property_type ILIKE') {
            out = out.filter(r => (r.property_type || '').toLowerCase().includes(needle));
          } else if (op === 'p.status =') {
            out = out.filter(r => r.status === val);
          } else if (op === 'pf.property_price >=') {
            out = out.filter(r => Number(r.property_price) >= Number(val));
          } else if (op === 'pf.property_price <=') {
            out = out.filter(r => Number(r.property_price) <= Number(val));
          } else if (op === 'pf.net_yield >=') {
            out = out.filter(r => Number(r.net_yield) >= Number(val));
          } else if (op === 'LIMIT') {
            out = out.slice(0, Number(val));
          }
        }
        return { rows: out };
      }

      // Investor queries
      if (s.includes('FROM users WHERE id = $1')) {
        const u = users.find(x => x.id === Number(params[0]));
        return { rows: u ? [u] : [] };
      }
      if (s.includes('FROM investments i')) {
        return { rows: investments.filter(i => i.user_id === Number(params[0])) };
      }
      if (s.includes('COALESCE(SUM(amount), 0) AS total_rental')) {
        const total = transactions
          .filter(t => t.user_id === Number(params[0]) && t.type === 'RENTAL' && t.status === 'SUCCESS')
          .reduce((acc, t) => acc + Number(t.amount), 0);
        return { rows: [{ total_rental: String(total) }] };
      }
      if (s.includes("t.type = 'RENTAL'")) {
        return {
          rows: transactions
            .filter(t => t.user_id === Number(params[0]) && t.type === 'RENTAL')
            .map(t => {
              const p = properties.find(x => x.id === t.property_id);
              const rd = rentalDistributions.find(d => d.property_id === t.property_id);
              return {
                ...t,
                rental_received: String(t.amount),
                property_title: p?.title,
                location: p?.location,
                month: rd?.month,
                year: rd?.year,
              };
            }),
        };
      }
      if (s.includes("t.type = 'INVEST'")) {
        return {
          rows: transactions
            .filter(t => t.user_id === Number(params[0]) && t.type === 'INVEST')
            .map(t => {
              const p = properties.find(x => x.id === t.property_id);
              return { ...t, property_title: p?.title, location: p?.location, property_status: p?.status };
            }),
        };
      }
      if (s.includes('t.transaction_hash IS NOT NULL')) {
        return {
          rows: transactions
            .filter(t => t.user_id === Number(params[0]) && t.transaction_hash)
            .map(t => {
              const p = properties.find(x => x.id === t.property_id);
              return { ...t, property_title: p?.title };
            }),
        };
      }
      if (s.includes('FROM transactions t')) {
        let rows = transactions.filter(t => t.user_id === Number(params[0]));
        if (s.includes('AND t.type = $2')) rows = rows.filter(t => t.type === params[1]);
        return {
          rows: rows.map(t => {
            const p = properties.find(x => x.id === t.property_id);
            return { ...t, property_title: p?.title, location: p?.location };
          }),
        };
      }

      // Builder queries
      if (s.includes('FROM builder_projects bp') && s.includes('WHERE bp.id = $1')) {
        const proj = builderProjects.find(p => p.id === Number(params[0]));
        if (!proj) return { rows: [] };
        if (s.includes("u.role = 'BUILDER'")) {
          const b = users.find(u => u.id === proj.builder_id && u.role === 'BUILDER');
          return { rows: b ? [b] : [] };
        }
        return { rows: [proj] };
      }
      if (s.includes('FROM builder_projects bp') && s.includes('LOWER(bp.title)')) {
        const needle = String(params[0] || '').replace(/%/g, '').toLowerCase();
        return { rows: builderProjects.filter(p => p.title.toLowerCase().includes(needle)) };
      }
      if (s.includes('FROM builder_projects bp')) {
        let out = [...builderProjects];
        const argMatches = [...s.matchAll(/(bp\.status = ANY|bp\.builder_id =|bp\.location ILIKE|bp\.property_type ILIKE|bp\.status =|LIMIT) \$(\d+)/g)];
        // Handle OR clause separately for BUILDER role
        if (s.includes('OR bp.builder_id =')) {
          const statuses = params[0];
          const uid = Number(params[1]);
          out = out.filter(p => statuses.includes(p.status) || p.builder_id === uid);
        }
        for (const m of argMatches) {
          const op = m[1];
          const val = params[Number(m[2]) - 1];
          if (op === 'bp.status = ANY' && !s.includes('OR bp.builder_id =')) {
            out = out.filter(p => val.includes(p.status));
          } else if (op === 'bp.builder_id =' && !s.includes('OR bp.builder_id =')) {
            out = out.filter(p => p.builder_id === Number(val));
          } else if (op === 'bp.location ILIKE') {
            const needle = String(val || '').replace(/%/g, '').toLowerCase();
            out = out.filter(p => (p.location || '').toLowerCase().includes(needle));
          } else if (op === 'bp.property_type ILIKE') {
            const needle = String(val || '').replace(/%/g, '').toLowerCase();
            out = out.filter(p => (p.property_type || '').toLowerCase().includes(needle));
          } else if (op === 'bp.status =') {
            out = out.filter(p => p.status === val);
          } else if (op === 'LIMIT') {
            out = out.slice(0, Number(val));
          }
        }
        return { rows: out };
      }
      if (s.includes('FROM users') && s.includes("role = 'BUILDER'")) {
        if (s.includes('WHERE id = $1')) {
          const b = users.find(u => u.id === Number(params[0]) && u.role === 'BUILDER');
          return { rows: b ? [b] : [] };
        }
        const needle = String(params[0] || '').replace(/%/g, '').toLowerCase();
        return { rows: users.filter(u => u.role === 'BUILDER' && (u.company_name || '').toLowerCase().includes(needle)) };
      }
      if (s.includes('FROM builder_projects WHERE builder_id = $1')) {
        let rows = builderProjects.filter(p => p.builder_id === Number(params[0]));
        if (Array.isArray(params[1])) rows = rows.filter(p => params[1].includes(p.status));
        return { rows };
      }
      if (s.includes('FROM project_milestones')) {
        return { rows: milestones.filter(m => m.project_id === Number(params[0])) };
      }
      if (s.includes('FROM project_updates')) {
        return { rows: projectUpdates.filter(u => u.project_id === Number(params[0])) };
      }
      if (s.includes('FROM project_documents')) {
        return { rows: projectDocuments.filter(d => d.project_id === Number(params[0])) };
      }
      if (s.includes('FROM builder_verifications')) {
        return { rows: [] };
      }

      return { rows: [] };
    },
  };
}

module.exports = { createSyntheticEvalDb };
