'use client';

import { ReportType } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileBarChart2 } from 'lucide-react';
import React, { useState } from 'react';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  StatusPill,
} from '../../../components/ui/primitives';
import { apiFetch, ApiClientError, downloadReportCsv } from '../../../lib/api';
import { useNexusAuth } from '../../../lib/auth-context';
import { useTenant } from '../../../lib/tenant-context';
import type { ReportDto } from '../../../lib/types';

export default function ReportsPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace } = useTenant();
  const queryClient = useQueryClient();

  const [type, setType] = useState<ReportType>(ReportType.OVERDUE_TASKS);
  const [title, setTitle] = useState('');
  const [selectedReport, setSelectedReport] = useState<ReportDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const reportsQuery = useQuery({
    queryKey: ['reports', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<ReportDto[]>('/reports?page=1&pageSize=25', {
        token,
        ...opts,
      });
      return res.data;
    },
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      const res = await apiFetch<ReportDto>('/reports/generate', {
        method: 'POST',
        token,
        ...opts,
        body: {
          type,
          ...(title.trim() ? { title: title.trim() } : {}),
        },
      });
      return res.data;
    },
    onSuccess: async (report) => {
      setTitle('');
      setError(null);
      setSelectedReport(report);
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate report');
    },
  });

  const handleExport = async (reportId: string) => {
    try {
      const token = await getToken();
      if (!token || !activeOrg || !activeWorkspace) return;
      await downloadReportCsv(reportId, {
        token,
        organizationId: activeOrg.id,
        workspaceId: activeWorkspace.id,
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'CSV export failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operational Reports"
        description="Generate live PostgreSQL reports and export formula-safe CSVs."
      />

      {error && <ErrorBanner message={error} />}

      <Card>
        <form
          className="grid gap-3 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            generateMutation.mutate();
          }}
        >
          <select
            value={type}
            onChange={(e) => setType(e.target.value as ReportType)}
            aria-label="Report type"
            className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
          >
            {Object.values(ReportType).map((rt) => (
              <option key={rt} value={rt}>
                {rt}
              </option>
            ))}
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Report title (optional)"
            className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 sm:col-span-2"
          />
          <Button type="submit" disabled={generateMutation.isPending}>
            <FileBarChart2 className="h-4 w-4" />
            {generateMutation.isPending ? 'Generating...' : 'Generate Report'}
          </Button>
        </form>
      </Card>

      {selectedReport && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">{selectedReport.title}</h2>
              <p className="font-mono text-[11px] text-zinc-400">
                {JSON.stringify(selectedReport.dataJson.summary)}
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleExport(selectedReport.id)}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
          <div className="overflow-x-auto rounded border border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-900 font-mono text-zinc-400">
                <tr>
                  {selectedReport.dataJson.columns.map((col) => (
                    <th key={col} className="px-3 py-2">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800 bg-zinc-950">
                {selectedReport.dataJson.rows.map((row, idx) => (
                  <tr key={idx}>
                    {selectedReport.dataJson.columns.map((col) => (
                      <td key={col} className="px-3 py-2 text-zinc-300">
                        {String(row[col] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {reportsQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : reportsQuery.error ? (
        <ErrorBanner
          message="Failed to load reports"
          onRetry={() => void reportsQuery.refetch()}
        />
      ) : (reportsQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No reports generated yet"
          description="Generate a report above or via the Command Center."
        />
      ) : (
        <div className="space-y-2.5">
          {(reportsQuery.data ?? []).map((r) => (
            <Card key={r.id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <StatusPill value={r.type} />
                  <span className="text-sm font-medium text-zinc-100">{r.title}</span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  {r.dataJson.rows.length} rows • {new Date(r.createdAt).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setSelectedReport(r)}
                >
                  View JSON
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleExport(r.id)}
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
