/**
 * OWNLY AI — Phase 6 Builder Portal Tools Test Suite
 *
 * Tests:
 *   - All 10 builder tools + getMyProjects
 *   - Visibility & authorization: VISITOR/INVESTOR cannot view PENDING/REJECTED
 *     projects; owning BUILDER & ADMIN can view their PENDING/REJECTED projects
 *   - Confidential info protection (no GST/PAN/CIN/email/doc URLs/bank details)
 *   - Distinction between verified COMPLETED milestones & builder-reported updates
 *   - Escrow disclosure (does not claim bank funds wired without ledger)
 */

const builderTools = require('../../ai/tools/builderTools');
const { getEnabledToolsForRole } = require('../../ai/tools/index');

function createMockBuilderDb() {
  const builders = [
    {
      id: 38,
      role: 'BUILDER',
      company_name: 'Apex Builders Pvt Ltd',
      builder_status: 'VERIFIED',
      rera_number: 'MAHA-BLD-38',
      gst_number: '27SECRETGST1234',
      website: 'https://apexbuilders.example',
      portfolio_url: 'https://apexbuilders.example/portfolio',
      created_at: '2026-01-01',
    },
    {
      id: 42,
      role: 'BUILDER',
      company_name: 'Pending Homes Ltd',
      builder_status: 'PENDING',
      rera_number: null,
      website: null,
      portfolio_url: null,
      created_at: '2026-02-01',
    },
  ];

  const projects = [
    {
      id: 5,
      builder_id: 38,
      title: 'Apex Sky Heights',
      property_type: 'Residential',
      location: 'Mumbai, BKC',
      description: 'Pre-construction residential tower.',
      total_funding_goal: '1000000',
      funded_amount: '400000',
      funding_deadline: '2026-12-31',
      construction_start: '2026-03-01',
      expected_completion: '2028-06-30',
      total_tokens: 100,
      token_price: '10000',
      status: 'APPROVED',
      rejection_reason: null,
      created_at: '2026-02-15',
    },
    {
      id: 6,
      builder_id: 42,
      title: 'Secret Pending Tower',
      property_type: 'Commercial',
      location: 'Pune',
      description: 'Draft pending project.',
      total_funding_goal: '5000000',
      funded_amount: '0',
      funding_deadline: '2027-01-31',
      construction_start: '2027-03-01',
      expected_completion: '2029-03-01',
      total_tokens: 500,
      token_price: '10000',
      status: 'PENDING',
      rejection_reason: null,
      created_at: '2026-03-01',
    },
  ];

  const milestones = [
    {
      id: 1,
      project_id: 5,
      milestone_name: 'Foundation Complete',
      description: 'Excavation and foundation pouring.',
      funding_percentage: '30',
      due_date: '2026-06-01',
      status: 'COMPLETED',
      completed_at: '2026-05-25',
    },
    {
      id: 2,
      project_id: 5,
      milestone_name: 'Superstructure 10th Floor',
      description: 'Slab casting up to 10th floor.',
      funding_percentage: '40',
      due_date: '2026-12-01',
      status: 'PENDING',
      completed_at: null,
    },
  ];

  const updates = [
    {
      id: 1,
      project_id: 5,
      author: 'Apex Builders Pvt Ltd',
      title: 'Piling Work Progress',
      description: 'Piling completed ahead of schedule.',
      photos_count: 3,
      created_at: '2026-05-10',
    },
  ];

  const documents = [
    { id: 1, project_id: 5, document_type: 'RERA_CERT', document_url: 'https://private.example/rera.pdf', uploaded_at: '2026-02-16' },
  ];

  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();

      if (s.includes('FROM builder_projects bp') && s.includes('WHERE bp.id = $1')) {
        if (s.includes('u.role = \'BUILDER\'')) {
          const p = projects.find(x => x.id === Number(params[0]));
          const b = p ? builders.find(x => x.id === p.builder_id) : null;
          return { rows: b ? [b] : [] };
        }
        const p = projects.find(x => x.id === Number(params[0]));
        if (!p) return { rows: [] };
        const b = builders.find(x => x.id === p.builder_id);
        return { rows: [{ ...p, company_name: b?.company_name, builder_status: b?.builder_status, rera_number: b?.rera_number, website: b?.website }] };
      }

      if (s.includes('FROM builder_projects bp') && s.includes('LOWER(bp.title)')) {
        const needle = String(params[0] || '').replace(/%/g, '').toLowerCase();
        return {
          rows: projects
            .filter(p => p.title.toLowerCase().includes(needle))
            .map(p => {
              const b = builders.find(x => x.id === p.builder_id);
              return { ...p, company_name: b?.company_name, builder_status: b?.builder_status, rera_number: b?.rera_number, website: b?.website };
            }),
        };
      }

      if (s.includes('FROM builder_projects bp')) {
        let rows = projects.map(p => {
          const b = builders.find(x => x.id === p.builder_id);
          return { ...p, company_name: b?.company_name, builder_status: b?.builder_status };
        });
        if (s.includes('bp.status = ANY($1)') && !s.includes('OR bp.builder_id')) {
          rows = rows.filter(r => params[0].includes(r.status));
        } else if (s.includes('OR bp.builder_id')) {
          rows = rows.filter(r => params[0].includes(r.status) || r.builder_id === Number(params[1]));
        } else if (s.includes('WHERE bp.builder_id = $1')) {
          rows = rows.filter(r => r.builder_id === Number(params[0]));
        }
        return { rows };
      }

      if (s.includes('FROM users') && s.includes("role = 'BUILDER'")) {
        if (s.includes('WHERE id = $1')) {
          const b = builders.find(x => x.id === Number(params[0]));
          return { rows: b ? [b] : [] };
        }
        const needle = String(params[0] || '').replace(/%/g, '').toLowerCase();
        return { rows: builders.filter(b => (b.company_name || '').toLowerCase().includes(needle)) };
      }

      if (s.includes('FROM builder_projects WHERE builder_id = $1')) {
        let rows = projects.filter(p => p.builder_id === Number(params[0]));
        if (Array.isArray(params[1])) rows = rows.filter(p => params[1].includes(p.status));
        return { rows };
      }

      if (s.includes('FROM project_milestones')) {
        return { rows: milestones.filter(m => m.project_id === Number(params[0])) };
      }
      if (s.includes('FROM project_updates')) {
        return { rows: updates.filter(u => u.project_id === Number(params[0])) };
      }
      if (s.includes('FROM project_documents')) {
        return { rows: documents.filter(d => d.project_id === Number(params[0])) };
      }
      if (s.includes('FROM builder_verifications')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
}

describe('Phase 6 — Builder Portal Tools', () => {
  const visitorCtx = () => ({ userId: null, role: 'VISITOR', db: createMockBuilderDb() });
  const ownerCtx = () => ({ userId: 42, role: 'BUILDER', db: createMockBuilderDb() });
  const adminCtx = () => ({ userId: 1, role: 'ADMIN', db: createMockBuilderDb() });

  it('exposes all 10 Phase 6 builder tools + getMyProjects appropriately', () => {
    const visitorTools = getEnabledToolsForRole('VISITOR').map(t => t.name);
    const builderToolsList = getEnabledToolsForRole('BUILDER').map(t => t.name);

    expect(visitorTools).toContain('searchBuilderProjects');
    expect(visitorTools).toContain('getProjectMilestones');
    expect(visitorTools).not.toContain('getMyProjects');
    expect(builderToolsList).toContain('getMyProjects');
  });

  it('1. searchBuilderProjects hides PENDING projects from visitors and exposes own to builder', async () => {
    const vRes = await builderTools.searchBuilderProjects.execute({}, visitorCtx());
    expect(vRes.ok).toBe(true);
    expect(vRes.data.projects.map(p => p.id)).toEqual([5]);

    const bRes = await builderTools.searchBuilderProjects.execute({ only_mine: true }, ownerCtx());
    expect(bRes.ok).toBe(true);
    expect(bRes.data.projects.map(p => p.id)).toEqual([6]);
  });

  it('2. getBuilderDetails omits confidential GST/document URLs', async () => {
    const res = await builderTools.getBuilderDetails.execute({ project_id: 5 }, visitorCtx());
    expect(res.ok).toBe(true);
    expect(res.data.builder.company_name).toBe('Apex Builders Pvt Ltd');
    expect(res.data.builder).not.toHaveProperty('gst_number');
  });

  it('3. getBuilderProjectDetails blocks visitors from PENDING project and allows owner/admin', async () => {
    const blocked = await builderTools.getBuilderProjectDetails.execute({ project_id: 6 }, visitorCtx());
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/Access denied/i);

    const ownerOk = await builderTools.getBuilderProjectDetails.execute({ project_id: 6 }, ownerCtx());
    expect(ownerOk.ok).toBe(true);
    expect(ownerOk.data.project.title).toBe('Secret Pending Tower');

    const adminOk = await builderTools.getBuilderProjectDetails.execute({ project_id: 6 }, adminCtx());
    expect(adminOk.ok).toBe(true);
  });

  it('4. getProjectFundingStatus & 5. getProjectMilestones return accurate funding and next milestone', async () => {
    const fund = await builderTools.getProjectFundingStatus.execute({ project_id: 5 }, visitorCtx());
    expect(fund.data.funding_percentage).toBe(40);
    expect(fund.data.remaining_funding_needed).toBe(600000);

    const ms = await builderTools.getProjectMilestones.execute({ project_id: 5 }, visitorCtx());
    expect(ms.data.completed_count).toBe(1);
    expect(ms.data.pending_count).toBe(1);
    expect(ms.data.completed_funding_percentage).toBe(30);
    expect(ms.data.next_pending_milestone.milestone_name).toBe('Superstructure 10th Floor');
  });

  it('6. getProjectProgress & 7. getProjectUpdates separate verified milestones from reported updates', async () => {
    const prog = await builderTools.getProjectProgress.execute({ project_id: 5 }, visitorCtx());
    expect(prog.data.verified_milestones.milestone_completion_pct).toBe(50);
    expect(prog.data.builder_reported_updates.recent_count).toBe(1);
    expect(prog.data.note).toMatch(/self-reported/i);

    const upd = await builderTools.getProjectUpdates.execute({ project_id: 5 }, visitorCtx());
    expect(upd.data.updates_count).toBe(1);
  });

  it('8. getProjectEscrowInformation does not invent bank wire status or account numbers', async () => {
    const esc = await builderTools.getProjectEscrowInformation.execute({ project_id: 5 }, visitorCtx());
    expect(esc.ok).toBe(true);
    expect(esc.data.bank_escrow_ledger_tracked_in_db).toBe(false);
    expect(esc.data.completed_milestones_tranche_pct).toBe(30);
    expect(esc.data.note).toMatch(/does not store an escrow bank ledger/i);
  });

  it('9. getProjectVerificationStatus & 10. getProjectCompletionInformation return accurate status and dates', async () => {
    const ver = await builderTools.getProjectVerificationStatus.execute({ project_id: 5 }, visitorCtx());
    expect(ver.data.project_status).toBe('APPROVED');
    expect(ver.data.builder_account_status).toBe('VERIFIED');
    expect(ver.data.uploaded_document_types[0].document_type).toBe('RERA_CERT');
    expect(ver.data.uploaded_document_types[0]).not.toHaveProperty('document_url');

    const comp = await builderTools.getProjectCompletionInformation.execute({ project_id: 5 }, visitorCtx());
    expect(comp.data.expected_completion).toBe('2028-06-30');
    expect(comp.data.is_completed).toBe(false);
  });
});
