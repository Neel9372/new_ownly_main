/**
 * OWNLY AI — Phase 6: Builder Portal Tools (READ-ONLY)
 *
 * Implements the 10 builder tools (+ getMyProjects for BUILDER):
 *   1. searchBuilderProjects
 *   2. getBuilderDetails
 *   3. getBuilderProjectDetails
 *   4. getProjectFundingStatus
 *   5. getProjectMilestones
 *   6. getProjectProgress
 *   7. getProjectUpdates
 *   8. getProjectEscrowInformation
 *   9. getProjectVerificationStatus
 *  10. getProjectCompletionInformation
 *
 * Security & data integrity rules:
 *   - Public visitors & investors can only view APPROVED / LIVE / COMPLETED
 *     projects; PENDING / REJECTED projects are visible ONLY to the owning
 *     builder or ADMIN.
 *   - Never exposes confidential builder info (email, password, GST/PAN/CIN
 *     doc URLs, private admin notes, or escrow bank details).
 *   - Distinguishes verified milestones (COMPLETED in DB) from builder-reported
 *     site updates (project_updates).
 *   - Never claims escrow bank funds have been wired/released unless backed by
 *     an actual escrow ledger (discloses absence of escrow bank ledger in DB).
 */

const { z } = require('zod');
const {
  VALID_ROLES,
  requireDb,
  requireAuthenticatedUser,
  toNum,
  roundTo,
  formatDateIso,
  formatZodIssues,
} = require('./shared');

const PUBLIC_PROJECT_STATUSES = ['APPROVED', 'LIVE', 'COMPLETED'];
const ALL_PROJECT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'LIVE', 'COMPLETED'];

const projectLookupSchema = z
  .object({
    project_id: z.coerce.number().int().positive().optional(),
    title: z.string().trim().min(1).max(200).optional(),
  })
  .refine(d => d.project_id !== undefined || d.title !== undefined, {
    message: 'Provide either project_id or title.',
  });

const searchBuilderSchema = z.object({
  query: z.string().trim().max(150).optional(),
  location: z.string().trim().max(120).optional(),
  property_type: z.string().trim().max(80).optional(),
  status: z.enum(ALL_PROJECT_STATUSES).optional(),
  only_mine: z.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

const builderLookupSchema = z
  .object({
    builder_id: z.coerce.number().int().positive().optional(),
    project_id: z.coerce.number().int().positive().optional(),
    company_name: z.string().trim().min(2).max(200).optional(),
  })
  .refine(
    d => d.builder_id !== undefined || d.project_id !== undefined || d.company_name !== undefined,
    { message: 'Provide builder_id, project_id, or company_name.' }
  );

function canViewProject(project, context) {
  const role = VALID_ROLES.has(context?.role) ? context.role : 'VISITOR';
  const userId = Number(context?.userId);
  if (role === 'ADMIN') return true;
  if (role === 'BUILDER' && Number.isInteger(userId) && project.builder_id === userId) return true;
  return PUBLIC_PROJECT_STATUSES.includes(project.status);
}

async function resolveVisibleProject(args, context) {
  const dbErr = requireDb(context);
  if (dbErr) return { errorResponse: dbErr };

  const parsed = projectLookupSchema.safeParse(args || {});
  if (!parsed.success) {
    return { errorResponse: { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` } };
  }

  const baseSelect = `
    SELECT bp.id, bp.builder_id, bp.title, bp.property_type, bp.location,
           bp.description, bp.total_funding_goal, bp.funded_amount,
           bp.funding_deadline, bp.construction_start, bp.expected_completion,
           bp.total_tokens, bp.token_price, bp.status, bp.rejection_reason,
           bp.created_at,
           u.company_name, u.builder_status, u.rera_number, u.website
    FROM builder_projects bp
    JOIN users u ON bp.builder_id = u.id
  `;

  let rows;
  if (parsed.data.project_id !== undefined) {
    const r = await context.db.query(`${baseSelect} WHERE bp.id = $1`, [parsed.data.project_id]);
    rows = r.rows || [];
  } else {
    const r = await context.db.query(
      `${baseSelect} WHERE LOWER(bp.title) LIKE LOWER($1) ORDER BY bp.id ASC LIMIT 3`,
      [`%${parsed.data.title}%`]
    );
    rows = r.rows || [];
  }

  if (rows.length === 0) {
    return {
      errorResponse: {
        ok: true,
        data: { found: false, message: 'No matching builder project was found.' },
      },
    };
  }

  // Filter to projects visible to this caller
  const visible = rows.filter(p => canViewProject(p, context));
  if (visible.length === 0) {
    return {
      errorResponse: {
        ok: false,
        error: 'Access denied. This builder project is not publicly available for your account.',
      },
    };
  }

  let project = visible[0];
  if (visible.length > 1 && parsed.data.title) {
    const exact = visible.find(p => p.title && p.title.toLowerCase() === parsed.data.title.toLowerCase());
    if (!exact) {
      return {
        errorResponse: {
          ok: true,
          data: {
            found: false,
            ambiguous: true,
            matches: visible.map(p => ({ id: p.id, title: p.title, location: p.location, status: p.status })),
            message: 'Multiple builder projects match that title. Please specify project_id.',
          },
        },
      };
    }
    project = exact;
  }

  return { project };
}

function summarizeProject(p, context) {
  const role = VALID_ROLES.has(context?.role) ? context.role : 'VISITOR';
  const isOwnerOrAdmin = role === 'ADMIN' || (role === 'BUILDER' && Number(context?.userId) === p.builder_id);
  const goal = toNum(p.total_funding_goal);
  const funded = toNum(p.funded_amount) || 0;
  const pct = goal && goal > 0 ? roundTo((funded / goal) * 100, 2) : null;

  return {
    id: p.id,
    title: p.title,
    property_type: p.property_type,
    location: p.location,
    status: p.status,
    builder_company: p.company_name || null,
    builder_status: p.builder_status || null,
    total_funding_goal: goal,
    funded_amount: funded,
    funding_percentage: pct,
    total_tokens: toNum(p.total_tokens),
    token_price: toNum(p.token_price),
    funding_deadline: formatDateIso(p.funding_deadline),
    construction_start: formatDateIso(p.construction_start),
    expected_completion: formatDateIso(p.expected_completion),
    ...(isOwnerOrAdmin && p.rejection_reason ? { rejection_reason: p.rejection_reason } : {}),
  };
}

// ── 1. searchBuilderProjects ──────────────────────────────────────────────────
const searchBuilderProjects = {
  name: 'searchBuilderProjects',
  description: 'Search builder pre-construction projects visible to the caller.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'searchBuilderProjects',
    description: 'Search builder projects in PostgreSQL. Public users see APPROVED/LIVE/COMPLETED projects; builders also see their own projects; admins see all.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword matching title, location, or builder company.' },
        location: { type: 'string', description: 'City or area filter.' },
        property_type: { type: 'string', description: 'Property type filter.' },
        status: { type: 'string', enum: ALL_PROJECT_STATUSES, description: 'Optional status filter.' },
        only_mine: { type: 'boolean', description: 'Builder only: filter to projects created by the signed-in builder.' },
        limit: { type: 'integer', description: 'Max projects to return (1-20, default 10).' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const dbErr = requireDb(context);
    if (dbErr) return dbErr;

    const parsed = searchBuilderSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }
    const f = parsed.data;
    const role = VALID_ROLES.has(context?.role) ? context.role : 'VISITOR';
    const userId = Number(context?.userId);

    if (f.only_mine && role !== 'BUILDER') {
      return { ok: false, error: 'only_mine is only available to authenticated BUILDER accounts.' };
    }
    if (f.status && !PUBLIC_PROJECT_STATUSES.includes(f.status) && role !== 'ADMIN' && role !== 'BUILDER') {
      return { ok: false, error: `Access denied. Non-public status "${f.status}" is restricted.` };
    }

    const conditions = [];
    const params = [];
    const push = (v) => {
      params.push(v);
      return `$${params.length}`;
    };

    if (role === 'ADMIN') {
      // Admin can see all
    } else if (role === 'BUILDER' && Number.isInteger(userId)) {
      if (f.only_mine) {
        conditions.push(`bp.builder_id = ${push(userId)}`);
      } else {
        const stParam = push(PUBLIC_PROJECT_STATUSES);
        const uidParam = push(userId);
        conditions.push(`(bp.status = ANY(${stParam}) OR bp.builder_id = ${uidParam})`);
      }
    } else {
      conditions.push(`bp.status = ANY(${push(PUBLIC_PROJECT_STATUSES)})`);
    }

    if (f.query) {
      const p = push(`%${f.query}%`);
      conditions.push(`(bp.title ILIKE ${p} OR bp.location ILIKE ${p} OR u.company_name ILIKE ${p})`);
    }
    if (f.location) {
      conditions.push(`bp.location ILIKE ${push(`%${f.location}%`)}`);
    }
    if (f.property_type) {
      conditions.push(`bp.property_type ILIKE ${push(`%${f.property_type}%`)}`);
    }
    if (f.status) {
      conditions.push(`bp.status = ${push(f.status)}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitParam = push(f.limit || 10);

    const res = await context.db.query(
      `SELECT bp.id, bp.builder_id, bp.title, bp.property_type, bp.location,
              bp.description, bp.total_funding_goal, bp.funded_amount,
              bp.funding_deadline, bp.construction_start, bp.expected_completion,
              bp.total_tokens, bp.token_price, bp.status, bp.rejection_reason,
              bp.created_at,
              u.company_name, u.builder_status
       FROM builder_projects bp
       JOIN users u ON bp.builder_id = u.id
       ${whereClause}
       ORDER BY bp.created_at DESC
       LIMIT ${limitParam}`,
      params
    );

    const projects = (res.rows || []).map(p => summarizeProject(p, context));
    return {
      ok: true,
      data: {
        found: projects.length,
        projects,
        message: projects.length === 0 ? 'No matching builder projects were found.' : undefined,
      },
    };
  },
};

// ── 2. getBuilderDetails ──────────────────────────────────────────────────────
const getBuilderDetails = {
  name: 'getBuilderDetails',
  description: 'Get public non-confidential profile details of a builder.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getBuilderDetails',
    description: 'Retrieve public builder company details (company name, verification status, RERA registration number if recorded, website, portfolio URL, and public projects) by builder_id, project_id, or company_name.',
    parameters: {
      type: 'object',
      properties: {
        builder_id: { type: 'integer', description: 'Builder user ID.' },
        project_id: { type: 'integer', description: 'Builder project ID to look up its builder.' },
        company_name: { type: 'string', description: 'Builder company name.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const dbErr = requireDb(context);
    if (dbErr) return dbErr;

    const parsed = builderLookupSchema.safeParse(args || {});
    if (!parsed.success) {
      return { ok: false, error: `Invalid arguments — ${formatZodIssues(parsed.error)}` };
    }

    let builderRow = null;
    if (parsed.data.project_id !== undefined) {
      const r = await context.db.query(
        `SELECT u.id, u.company_name, u.builder_status, u.rera_number, u.website, u.portfolio_url, u.created_at
         FROM builder_projects bp
         JOIN users u ON bp.builder_id = u.id
         WHERE bp.id = $1 AND u.role = 'BUILDER'`,
        [parsed.data.project_id]
      );
      builderRow = r.rows[0] || null;
    } else if (parsed.data.builder_id !== undefined) {
      const r = await context.db.query(
        `SELECT id, company_name, builder_status, rera_number, website, portfolio_url, created_at
         FROM users
         WHERE id = $1 AND role = 'BUILDER'`,
        [parsed.data.builder_id]
      );
      builderRow = r.rows[0] || null;
    } else {
      const r = await context.db.query(
        `SELECT id, company_name, builder_status, rera_number, website, portfolio_url, created_at
         FROM users
         WHERE role = 'BUILDER' AND LOWER(company_name) LIKE LOWER($1)
         ORDER BY id ASC LIMIT 1`,
        [`%${parsed.data.company_name}%`]
      );
      builderRow = r.rows[0] || null;
    }

    if (!builderRow) {
      return { ok: true, data: { found: false, message: 'No matching builder profile was found.' } };
    }

    const role = VALID_ROLES.has(context?.role) ? context.role : 'VISITOR';
    const isOwnerOrAdmin = role === 'ADMIN' || (role === 'BUILDER' && Number(context?.userId) === builderRow.id);

    const projRes = await context.db.query(
      isOwnerOrAdmin
        ? `SELECT id, title, status, location FROM builder_projects WHERE builder_id = $1 ORDER BY id DESC`
        : `SELECT id, title, status, location FROM builder_projects WHERE builder_id = $1 AND status = ANY($2) ORDER BY id DESC`,
      isOwnerOrAdmin ? [builderRow.id] : [builderRow.id, PUBLIC_PROJECT_STATUSES]
    );

    return {
      ok: true,
      data: {
        found: true,
        builder: {
          builder_id: builderRow.id,
          company_name: builderRow.company_name || null,
          builder_status: builderRow.builder_status,
          rera_number: builderRow.rera_number || null,
          website: builderRow.website || null,
          portfolio_url: builderRow.portfolio_url || null,
          member_since: formatDateIso(builderRow.created_at),
          projects: projRes.rows || [],
        },
        privacy_note: 'Confidential registration identifiers (GST, PAN, CIN, personal email, and license documents) are omitted from assistant responses.',
      },
    };
  },
};

// ── 3. getBuilderProjectDetails ───────────────────────────────────────────────
const getBuilderProjectDetails = {
  name: 'getBuilderProjectDetails',
  description: 'Get full details of a builder project including milestones, documents, and updates.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getBuilderProjectDetails',
    description: 'Retrieve full details for a builder project (overview, funding, construction dates, milestones, uploaded document types, and site updates) by project_id or title.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;

    const [msRes, docRes, updRes] = await Promise.all([
      context.db.query(
        `SELECT id, milestone_name, description, funding_percentage, due_date, status, completed_at
         FROM project_milestones WHERE project_id = $1 ORDER BY due_date ASC, id ASC`,
        [p.id]
      ),
      context.db.query(
        `SELECT id, document_type, uploaded_at
         FROM project_documents WHERE project_id = $1 ORDER BY uploaded_at DESC`,
        [p.id]
      ),
      context.db.query(
        `SELECT id, author, title, description, photos_count, created_at
         FROM project_updates WHERE project_id = $1 ORDER BY created_at DESC`,
        [p.id]
      ),
    ]);

    return {
      ok: true,
      data: {
        found: true,
        project: {
          ...summarizeProject(p, context),
          description: p.description || null,
          builder_rera_number: p.rera_number || null,
          builder_website: p.website || null,
        },
        milestones: (msRes.rows || []).map(m => ({
          id: m.id,
          milestone_name: m.milestone_name,
          description: m.description || null,
          funding_percentage: toNum(m.funding_percentage),
          due_date: formatDateIso(m.due_date),
          status: m.status,
          completed_at: formatDateIso(m.completed_at),
        })),
        documents: (docRes.rows || []).map(d => ({
          id: d.id,
          document_type: d.document_type,
          uploaded_at: formatDateIso(d.uploaded_at),
        })),
        updates: (updRes.rows || []).map(u => ({
          id: u.id,
          author: u.author,
          title: u.title,
          description: u.description,
          photos_count: toNum(u.photos_count) || 0,
          posted_at: formatDateIso(u.created_at),
        })),
      },
    };
  },
};

// ── 4. getProjectFundingStatus ────────────────────────────────────────────────
const getProjectFundingStatus = {
  name: 'getProjectFundingStatus',
  description: 'Get funding target, amount raised, percentage funded, and token pricing for a builder project.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getProjectFundingStatus',
    description: 'Retrieve funding progress (total funding goal, funded amount, percentage funded, token price, total tokens, funding deadline) for a builder project.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;
    const goal = toNum(p.total_funding_goal);
    const funded = toNum(p.funded_amount) || 0;
    const remaining = goal !== null ? Math.max(0, roundTo(goal - funded, 2)) : null;

    return {
      ok: true,
      data: {
        found: true,
        project_id: p.id,
        title: p.title,
        status: p.status,
        total_funding_goal: goal,
        funded_amount: funded,
        remaining_funding_needed: remaining,
        funding_percentage: goal && goal > 0 ? roundTo((funded / goal) * 100, 2) : null,
        total_tokens: toNum(p.total_tokens),
        token_price: toNum(p.token_price),
        funding_deadline: formatDateIso(p.funding_deadline),
      },
    };
  },
};

// ── 5. getProjectMilestones ───────────────────────────────────────────────────
const getProjectMilestones = {
  name: 'getProjectMilestones',
  description: 'Get milestones for a builder project, distinguishing COMPLETED vs PENDING milestones.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getProjectMilestones',
    description: 'Retrieve verified milestones (COMPLETED vs PENDING), their funding tranche percentages, due dates, and the next pending milestone for a builder project.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;

    const res = await context.db.query(
      `SELECT id, milestone_name, description, funding_percentage, due_date, status, completed_at
       FROM project_milestones
       WHERE project_id = $1
       ORDER BY due_date ASC, id ASC`,
      [p.id]
    );

    const milestones = (res.rows || []).map(m => ({
      id: m.id,
      milestone_name: m.milestone_name,
      description: m.description || null,
      funding_percentage: toNum(m.funding_percentage),
      due_date: formatDateIso(m.due_date),
      status: m.status,
      completed_at: formatDateIso(m.completed_at),
    }));

    const completed = milestones.filter(m => m.status === 'COMPLETED');
    const pending = milestones.filter(m => m.status !== 'COMPLETED');

    return {
      ok: true,
      data: {
        found: true,
        project_id: p.id,
        title: p.title,
        total_milestones: milestones.length,
        completed_count: completed.length,
        pending_count: pending.length,
        completed_funding_percentage: roundTo(
          completed.reduce((s, m) => s + (m.funding_percentage || 0), 0),
          2
        ),
        next_pending_milestone: pending[0] || null,
        milestones,
        message: milestones.length === 0 ? 'No milestones have been defined for this project yet.' : undefined,
      },
    };
  },
};

// ── 6. getProjectProgress ─────────────────────────────────────────────────────
const getProjectProgress = {
  name: 'getProjectProgress',
  description: 'Get construction progress combining verified milestones separately from reported updates.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getProjectProgress',
    description: 'Retrieve construction progress for a builder project, explicitly separating admin-verified milestone completions from builder-reported site updates.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;

    const [msRes, updRes] = await Promise.all([
      context.db.query(
        `SELECT id, milestone_name, funding_percentage, due_date, status, completed_at
         FROM project_milestones WHERE project_id = $1 ORDER BY due_date ASC, id ASC`,
        [p.id]
      ),
      context.db.query(
        `SELECT id, author, title, description, photos_count, created_at
         FROM project_updates WHERE project_id = $1 ORDER BY created_at DESC LIMIT 5`,
        [p.id]
      ),
    ]);

    const milestones = msRes.rows || [];
    const completed = milestones.filter(m => m.status === 'COMPLETED');
    const pending = milestones.filter(m => m.status !== 'COMPLETED');
    const milestoneProgressPct = milestones.length > 0
      ? roundTo((completed.length / milestones.length) * 100, 2)
      : null;

    return {
      ok: true,
      data: {
        found: true,
        project_id: p.id,
        title: p.title,
        project_status: p.status,
        verified_milestones: {
          total_milestones: milestones.length,
          completed_milestones: completed.length,
          pending_milestones: pending.length,
          milestone_completion_pct: milestoneProgressPct,
          completed_tranche_pct: roundTo(
            completed.reduce((s, m) => s + (toNum(m.funding_percentage) || 0), 0),
            2
          ),
          next_milestone: pending[0]
            ? {
                milestone_name: pending[0].milestone_name,
                due_date: formatDateIso(pending[0].due_date),
                funding_percentage: toNum(pending[0].funding_percentage),
              }
            : null,
        },
        builder_reported_updates: {
          recent_count: (updRes.rows || []).length,
          latest_updates: (updRes.rows || []).map(u => ({
            id: u.id,
            author: u.author,
            title: u.title,
            description: u.description,
            photos_count: toNum(u.photos_count) || 0,
            posted_at: formatDateIso(u.created_at),
          })),
        },
        note: 'Verified milestones reflect admin-marked COMPLETED records in project_milestones; project_updates are self-reported by the builder.',
      },
    };
  },
};

// ── 7. getProjectUpdates ──────────────────────────────────────────────────────
const getProjectUpdates = {
  name: 'getProjectUpdates',
  description: 'Get builder-posted construction site updates for a project.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getProjectUpdates',
    description: 'Retrieve builder-posted site updates (title, description, author, photo count, date) for a builder project.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;

    const res = await context.db.query(
      `SELECT id, author, title, description, photos_count, created_at
       FROM project_updates
       WHERE project_id = $1
       ORDER BY created_at DESC`,
      [p.id]
    );

    const updates = (res.rows || []).map(u => ({
      id: u.id,
      author: u.author,
      title: u.title,
      description: u.description,
      photos_count: toNum(u.photos_count) || 0,
      posted_at: formatDateIso(u.created_at),
    }));

    return {
      ok: true,
      data: {
        found: true,
        project_id: p.id,
        title: p.title,
        updates_count: updates.length,
        updates,
        message: updates.length === 0 ? 'No site updates have been posted for this project yet.' : undefined,
        note: 'Site updates are builder-reported progress notes, not independent audit certifications.',
      },
    };
  },
};

// ── 8. getProjectEscrowInformation ────────────────────────────────────────────
const getProjectEscrowInformation = {
  name: 'getProjectEscrowInformation',
  description: 'Get milestone tranche schedule and disclose escrow ledger limitations.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getProjectEscrowInformation',
    description: 'Retrieve milestone-based tranche percentages for a builder project. Never exposes confidential bank/escrow account details and never claims bank funds were wired without verified ledger records.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;

    const msRes = await context.db.query(
      `SELECT id, milestone_name, funding_percentage, due_date, status, completed_at
       FROM project_milestones
       WHERE project_id = $1
       ORDER BY due_date ASC, id ASC`,
      [p.id]
    );

    const goal = toNum(p.total_funding_goal);
    const milestones = (msRes.rows || []).map(m => {
      const pct = toNum(m.funding_percentage) || 0;
      return {
        id: m.id,
        milestone_name: m.milestone_name,
        tranche_percentage: pct,
        scheduled_tranche_inr: goal !== null ? roundTo((goal * pct) / 100, 2) : null,
        status: m.status,
        completed_at: formatDateIso(m.completed_at),
      };
    });

    const completedPct = roundTo(
      milestones.filter(m => m.status === 'COMPLETED').reduce((s, m) => s + m.tranche_percentage, 0),
      2
    );

    return {
      ok: true,
      data: {
        found: true,
        project_id: p.id,
        title: p.title,
        total_funding_goal: goal,
        funded_amount: toNum(p.funded_amount) || 0,
        completed_milestones_tranche_pct: completedPct,
        milestone_tranches: milestones,
        bank_escrow_ledger_tracked_in_db: false,
        note: 'OWNLY PostgreSQL tracks milestone completion status (PENDING/COMPLETED) and scheduled tranche percentages, but does not store an escrow bank ledger, account numbers, or verified bank wire disbursement receipts.',
      },
    };
  },
};

// ── 9. getProjectVerificationStatus ───────────────────────────────────────────
const getProjectVerificationStatus = {
  name: 'getProjectVerificationStatus',
  description: 'Get verification status of a builder project and its builder without exposing confidential documents.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getProjectVerificationStatus',
    description: 'Check whether a builder project is PENDING/APPROVED/REJECTED/LIVE/COMPLETED, whether the builder account is VERIFIED, and which document types have been uploaded.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;

    const [docRes, bvRes] = await Promise.all([
      context.db.query(
        `SELECT document_type, uploaded_at FROM project_documents WHERE project_id = $1 ORDER BY uploaded_at DESC`,
        [p.id]
      ),
      context.db.query(
        `SELECT mca_check_status, rera_check_status, admin_review_status, reviewed_at
         FROM builder_verifications WHERE builder_id = $1`,
        [p.builder_id]
      ),
    ]);

    const bv = bvRes.rows[0] || null;

    return {
      ok: true,
      data: {
        found: true,
        project_id: p.id,
        title: p.title,
        project_status: p.status,
        builder_company: p.company_name || null,
        builder_account_status: p.builder_status,
        builder_rera_number: p.rera_number || null,
        uploaded_document_types: (docRes.rows || []).map(d => ({
          document_type: d.document_type,
          uploaded_at: formatDateIso(d.uploaded_at),
        })),
        builder_verification_record: bv
          ? {
              mca_check_status: bv.mca_check_status,
              rera_check_status: bv.rera_check_status,
              admin_review_status: bv.admin_review_status,
              reviewed_at: formatDateIso(bv.reviewed_at),
            }
          : null,
        note: 'Project approval (APPROVED/LIVE) reflects platform admin review; live government RERA status must still be independently verified on the state RERA portal.',
      },
    };
  },
};

// ── 10. getProjectCompletionInformation ───────────────────────────────────────
const getProjectCompletionInformation = {
  name: 'getProjectCompletionInformation',
  description: 'Get construction start, expected completion date, funding deadline, and milestone counts.',
  allowedRoles: ['VISITOR', 'INVESTOR', 'BUILDER', 'ADMIN'],
  enabled: true,
  declaration: {
    name: 'getProjectCompletionInformation',
    description: 'Retrieve timeline and completion details (construction start, expected completion, funding deadline, status, and remaining milestones) for a builder project.',
    parameters: {
      type: 'object',
      properties: {
        project_id: { type: 'integer', description: 'Builder project ID.' },
        title: { type: 'string', description: 'Builder project title.' },
      },
      required: [],
    },
  },
  async execute(args, context) {
    const resolved = await resolveVisibleProject(args, context);
    if (resolved.errorResponse) return resolved.errorResponse;
    const p = resolved.project;

    const msRes = await context.db.query(
      `SELECT milestone_name, due_date, status, completed_at
       FROM project_milestones
       WHERE project_id = $1
       ORDER BY due_date ASC, id ASC`,
      [p.id]
    );
    const milestones = msRes.rows || [];
    const completed = milestones.filter(m => m.status === 'COMPLETED');
    const pending = milestones.filter(m => m.status !== 'COMPLETED');

    return {
      ok: true,
      data: {
        found: true,
        project_id: p.id,
        title: p.title,
        status: p.status,
        is_completed: p.status === 'COMPLETED',
        construction_start: formatDateIso(p.construction_start),
        expected_completion: formatDateIso(p.expected_completion),
        funding_deadline: formatDateIso(p.funding_deadline),
        completed_milestones: completed.length,
        pending_milestones: pending.length,
        next_pending_milestone: pending[0]
          ? {
              milestone_name: pending[0].milestone_name,
              due_date: formatDateIso(pending[0].due_date),
            }
          : null,
      },
    };
  },
};

// ── Builder-only self-query helper (back-compat for getMyProjects) ────────────
const getMyProjects = {
  name: 'getMyProjects',
  description: 'Get the authenticated builder\'s own submitted projects.',
  allowedRoles: ['BUILDER'],
  enabled: true,
  declaration: {
    name: 'getMyProjects',
    description: 'Retrieve the currently signed-in builder\'s own projects (including PENDING, APPROVED, REJECTED, LIVE, COMPLETED).',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  async execute(_args, context) {
    const dbErr = requireDb(context);
    if (dbErr) return dbErr;
    const auth = requireAuthenticatedUser(context, ['BUILDER']);
    if (auth.error) return { ok: false, error: auth.error };

    return searchBuilderProjects.execute({ only_mine: true, limit: 20 }, context);
  },
};

module.exports = {
  searchBuilderProjects,
  getBuilderDetails,
  getBuilderProjectDetails,
  getProjectFundingStatus,
  getProjectMilestones,
  getProjectProgress,
  getProjectUpdates,
  getProjectEscrowInformation,
  getProjectVerificationStatus,
  getProjectCompletionInformation,
  getMyProjects,
  PUBLIC_PROJECT_STATUSES,
};
