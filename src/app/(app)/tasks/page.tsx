'use client';

import Link from 'next/link';
import type { Paginated } from '@/lib/api';
import { fmtDateTime, fmtQty } from '@/lib/format';
import { useApi, useMe } from '@/lib/hooks';
import { LANDING, can } from '@/lib/roles';
import type { Adjustment, Hold, MaterialIssue, MaterialRequest, PackageListItem, ReceiptListItem, SampleListItem } from '@/lib/types';
import { Card, ErrorState, LinkButton, Loading, PageHeader } from '@/components/ui';
import { StatusBadge } from '@/components/StatusBadge';
import { Icons } from '@/components/icons';

type WarehouseDash = {
  awaiting_label: number;
  awaiting_putaway: number;
  pending_qc: number;
  on_hold: number;
};

type LabDash = {
  packages_awaiting_sampling?: number;
  awaiting_collection?: number;
  awaiting_tests?: number;
  in_progress: number;
  awaiting_review?: number;
  retest_queue?: number;
};

function TaskRow({ href, title, meta, badge }: {
  href: string; title: string; meta: string; badge?: { status: string; label?: string };
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-[48px] items-center justify-between gap-3 rounded-lg border border-slate-200/80 px-3 py-2.5 transition hover:bg-slate-50 active:bg-slate-100"
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-slate-900">{title}</div>
          <div className="truncate text-xs text-slate-500">{meta}</div>
        </div>
        {badge && <StatusBadge status={badge.status} label={badge.label} />}
      </Link>
    </li>
  );
}

/**
 * Mobile-oriented pending work hub built strictly from existing role-authorized APIs.
 * Every action and list stays subject to backend authorization.
 */
export default function TasksPage() {
  const me = useMe();
  const role = me.data?.role;

  const showGate = role === 'GATE' || role === 'RECEIVING';
  const showWarehouse = role === 'WAREHOUSE' || role === 'ADMIN' || role === 'MANAGER';
  const showLab = role === 'LAB' || role === 'ADMIN' || role === 'MANAGER';
  const showRequests = role === 'FACTORY' || role === 'WAREHOUSE' || role === 'ADMIN' || role === 'MANAGER';
  const showIssuesAck = role === 'FACTORY';
  const showPendingLabels = role === 'RECEIVING' || role === 'WAREHOUSE';
  const showOversight = role === 'ADMIN' || role === 'MANAGER' || role === 'AUDITOR';

  const receipts = useApi<Paginated<ReceiptListItem>>(
    showGate ? 'receiving/goods-receipts' : null,
    { page_size: 8 },
  );
  const pendingPackages = useApi<Paginated<PackageListItem>>(
    showPendingLabels ? 'inventory/packages' : null,
    { status: 'CREATED', page_size: 6 },
  );
  const whDash = useApi<WarehouseDash>(showWarehouse ? 'inventory/stock/dashboard' : null);
  const labDash = useApi<LabDash>(showLab ? 'laboratory/samples/dashboard' : null);
  const activeSamples = useApi<Paginated<SampleListItem>>(
    showLab ? 'laboratory/samples' : null,
    { active: true, page_size: 8 },
  );
  const requests = useApi<Paginated<MaterialRequest>>(
    showRequests ? 'inventory/requests' : null,
    { page_size: 8 },
  );
  const issuesToAck = useApi<Paginated<MaterialIssue>>(
    showIssuesAck ? 'inventory/issues' : null,
    { status: 'ISSUED', page_size: 8 },
  );
  const pendingAdjustments = useApi<Paginated<Adjustment>>(
    showOversight ? 'inventory/adjustments' : null,
    { status: 'PENDING', page_size: 5 },
  );
  const activeHolds = useApi<Paginated<Hold>>(
    showOversight ? 'laboratory/holds' : null,
    { is_active: true, page_size: 5 },
  );

  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (!me.data || !role) return <Loading />;

  const landing = LANDING[role] || '/packages';

  return (
    <div className="space-y-4">
      <PageHeader
        title="My tasks"
        subtitle={`Quick entry points and pending work for ${me.data.role_display}.`}
      />

      <Card title="Quick actions">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {role !== 'FACTORY' && (
            <LinkButton href="/scan" variant="primary" size="lg">
              <Icons.scan size={20} /> Scan package
            </LinkButton>
          )}
          <LinkButton href={landing} variant="secondary" size="lg">
            <Icons.dashboard size={20} /> Open dashboard
          </LinkButton>
          {can.createReceipt(role) && (
            <LinkButton href="/receipts/new" variant="secondary" size="lg">
              <Icons.truck size={20} /> New gate entry
            </LinkButton>
          )}
          {can.raiseRequest(role) && (
            <LinkButton href="/requests/new" variant={role === 'FACTORY' ? 'primary' : 'secondary'} size="lg">
              <Icons.clipboard size={20} /> New material request
            </LinkButton>
          )}
          {role === 'RECEIVING' && (
            <LinkButton href="/unloading" variant="secondary" size="lg">
              <Icons.unload size={20} /> Unloading queue
            </LinkButton>
          )}
        </div>
      </Card>

      {showWarehouse && whDash.data && (
        <Card title="Warehouse workload" actions={<Link className="text-sm font-medium text-brand-700 hover:underline" href="/stock">Open stock</Link>}>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Link href="/packages?status=CREATED" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
              <div className="text-xs font-medium text-slate-500">Awaiting label</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{whDash.data.awaiting_label}</div>
            </Link>
            <Link href="/packages?status=AWAITING_PUTAWAY" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
              <div className="text-xs font-medium text-slate-500">Awaiting put-away</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{whDash.data.awaiting_putaway}</div>
            </Link>
            <Link href="/packages?qc_status=PENDING_SAMPLING" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
              <div className="text-xs font-medium text-slate-500">Pending QC</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{whDash.data.pending_qc}</div>
            </Link>
            <Link href="/holds" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
              <div className="text-xs font-medium text-slate-500">On hold</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{whDash.data.on_hold}</div>
            </Link>
          </div>
        </Card>
      )}

      {showLab && labDash.data && (
        <Card title="Laboratory queue" actions={<Link className="text-sm font-medium text-brand-700 hover:underline" href="/lab">Open lab</Link>}>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <Link href="/lab" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
              <div className="text-xs font-medium text-slate-500">Awaiting sample</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {labDash.data.packages_awaiting_sampling ?? (labDash.data.awaiting_collection ?? 0) + (labDash.data.awaiting_tests ?? 0)}
              </div>
            </Link>
            <Link href="/lab" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
              <div className="text-xs font-medium text-slate-500">In progress</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{labDash.data.in_progress}</div>
            </Link>
            <Link href="/lab" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
              <div className="text-xs font-medium text-slate-500">Active samples</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{activeSamples.data?.count ?? activeSamples.data?.results.length ?? 0}</div>
            </Link>
          </div>
          {activeSamples.data?.results.length ? (
            <ul className="mt-3 space-y-2">
              {activeSamples.data.results.map((s) => (
                <TaskRow
                  key={s.id}
                  href={`/lab/samples/${s.id}`}
                  title={`${s.sample_id} · ${s.material_code}`}
                  meta={`Batch ${s.batch_number || '—'} · ${fmtDateTime(s.created_at)}`}
                  badge={{ status: s.status }}
                />
              ))}
            </ul>
          ) : null}
        </Card>
      )}

      {showPendingLabels && pendingPackages.data && pendingPackages.data.results.length > 0 && (
        <Card title="Packages awaiting label" actions={<Link className="text-sm font-medium text-brand-700 hover:underline" href="/packages?status=CREATED">View all</Link>}>
          <ul className="space-y-2">
            {pendingPackages.data.results.map((p) => (
              <TaskRow
                key={p.id}
                href={`/packages/${p.id}`}
                title={`${p.package_id} · ${p.material_code}`}
                meta={`${fmtQty(p.current_quantity, p.unit_symbol)} · ${p.receipt_number}`}
                badge={{ status: p.status, label: p.status_display }}
              />
            ))}
          </ul>
        </Card>
      )}

      {showIssuesAck && (
        <Card title="Issues awaiting acknowledgement" actions={<Link className="text-sm font-medium text-brand-700 hover:underline" href="/issues">All issues</Link>}>
          {issuesToAck.isLoading ? <Loading /> : issuesToAck.error ? <ErrorState error={issuesToAck.error} /> : issuesToAck.data?.results.length ? (
            <ul className="space-y-2">
              {issuesToAck.data.results.map((i) => (
                <TaskRow
                  key={i.id}
                  href={`/issues/${i.id}`}
                  title={i.issue_number}
                  meta={`${i.factory_name} · ${fmtDateTime(i.issue_datetime)}`}
                  badge={{ status: i.status }}
                />
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No issued dispatches awaiting acknowledgement.</p>}
        </Card>
      )}

      {showOversight && (
        <Card title="Quality & stock oversight" actions={<Link className="text-sm font-medium text-brand-700 hover:underline" href="/management">Management</Link>}>
          {pendingAdjustments.isLoading || activeHolds.isLoading ? <Loading /> : pendingAdjustments.error ? (
            <ErrorState error={pendingAdjustments.error} onRetry={() => pendingAdjustments.refetch()} />
          ) : activeHolds.error ? (
            <ErrorState error={activeHolds.error} onRetry={() => activeHolds.refetch()} />
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <Link href="/stock-control" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
                <div className="text-xs font-medium text-slate-500">Pending adjustments</div>
                <div className="mt-1 text-xl font-bold text-slate-900">{pendingAdjustments.data?.count ?? 0}</div>
              </Link>
              <Link href="/holds" className="min-h-[44px] rounded-lg border border-slate-200 p-3 active:bg-slate-50">
                <div className="text-xs font-medium text-slate-500">Active holds / recalls</div>
                <div className="mt-1 text-xl font-bold text-slate-900">{activeHolds.data?.count ?? 0}</div>
              </Link>
            </div>
          )}
        </Card>
      )}

      {showRequests && (
        <Card title="Recent material requests" actions={<Link className="text-sm font-medium text-brand-700 hover:underline" href="/requests">View all</Link>}>
          {requests.isLoading ? <Loading /> : requests.error ? (
            <ErrorState error={requests.error} onRetry={() => requests.refetch()} />
          ) : requests.data?.results.length ? (
            <ul className="space-y-2">
              {requests.data.results.slice(0, 6).map((r) => (
                <TaskRow
                  key={r.id}
                  href={`/requests/${r.id}`}
                  title={`${r.request_number} · ${r.factory_name}`}
                  meta={`${r.lines.length} line(s) · ${fmtDateTime(r.created_at)}`}
                  badge={{ status: r.status, label: r.status_display }}
                />
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No requests yet.</p>}
        </Card>
      )}

      {showGate && (
        <Card title="Recent gate entries" actions={<Link className="text-sm font-medium text-brand-700 hover:underline" href="/gate">Gate register</Link>}>
          {receipts.isLoading ? <Loading /> : receipts.error ? (
            <ErrorState error={receipts.error} onRetry={() => receipts.refetch()} />
          ) : receipts.data?.results.length ? (
            <ul className="space-y-2">
              {receipts.data.results.slice(0, 6).map((g) => (
                <TaskRow
                  key={g.id}
                  href={`/receipts/${g.id}`}
                  title={`${g.receipt_number} · ${g.vehicle_number}`}
                  meta={`${g.supplier_name} · Invoice ${g.invoice_number}`}
                  badge={{ status: g.status, label: g.status_display }}
                />
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No gate entries recorded yet.</p>}
        </Card>
      )}
    </div>
  );
}
