'use client';

import * as React from 'react';
import { FileCode2, Loader2, Plus } from 'lucide-react';
import type { AgentReleaseDto } from '@jiass/contracts';
import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { DataTable, TableWrapper, Td, Th } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { formatShortDate } from '@/lib/utils';

export default function AdminReleasesPage() {
  const { pushToast } = useToast();
  const [releases, setReleases] = React.useState<AgentReleaseDto[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [open, setOpen] = React.useState(false);

  const [version, setVersion] = React.useState('1.0.1');
  const [channel, setChannel] = React.useState<'stable' | 'beta'>('stable');
  const [fileName, setFileName] = React.useState('JiassEmulatorOptimizerSetup-1.0.1-x64.exe');
  const [downloadUrl, setDownloadUrl] = React.useState('https://jiasserver.pages.dev/downloads/v1.0.1');
  const [sha256Checksum, setSha256Checksum] = React.useState('pending_phase_7_sha256_checksum_value');
  const [signatureBase64, setSignatureBase64] = React.useState('pending_phase_7_ed25519_signature');
  const [minOsVersion, setMinOsVersion] = React.useState('Windows 10 21H2 (x64)');
  const [releaseNotes, setReleaseNotes] = React.useState('');
  const [isMandatory, setIsMandatory] = React.useState(false);

  const loadReleases = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ releases: AgentReleaseDto[] }>('/api/admin/releases');
      setReleases(res.releases);
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Unable to load releases',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  React.useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/releases', {
        method: 'POST',
        body: {
          version: version.trim(),
          channel,
          fileName: fileName.trim(),
          fileSizeMb: 44.0,
          downloadUrl: downloadUrl.trim(),
          sha256Checksum: sha256Checksum.trim(),
          signatureBase64: signatureBase64.trim(),
          minOsVersion: minOsVersion.trim(),
          releaseNotes: releaseNotes.trim(),
          isMandatory,
          isPublished: true,
        },
      });
      pushToast({ tone: 'success', title: `Release v${version} saved in Cloudflare D1` });
      setOpen(false);
      setReleaseNotes('');
      await loadReleases();
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Publish failed',
        description: err instanceof ApiClientError ? err.message : 'Request failed.',
      });
    }
  };

  return (
    <AdminShell title="Agent Releases">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Windows Agent Release Manifests</h2>
          <p className="text-sm text-text-secondary">
            Manage release metadata in Cloudflare D1. Binary signing occurs in Phase 7.
          </p>
        </div>
        <Button variant="primary" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Release Metadata
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-secondary" />
          Loading releases...
        </div>
      ) : (
        <TableWrapper>
          <DataTable>
            <thead>
              <tr>
                <Th>Version &amp; File</Th>
                <Th>Channel</Th>
                <Th>Min OS</Th>
                <Th>Checksum</Th>
                <Th>Status</Th>
                <Th>Published</Th>
              </tr>
            </thead>
            <tbody>
              {releases.map((rel) => (
                <tr key={rel.id} className="hover:bg-surface-hover/50">
                  <Td>
                    <div className="flex items-center gap-2">
                      <FileCode2 className="h-4 w-4 text-secondary" />
                      <span className="font-semibold text-white">v{rel.version}</span>
                      {rel.isMandatory ? <Badge variant="warning">Mandatory</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-xs text-text-secondary">{rel.fileName}</p>
                  </Td>
                  <Td>
                    <Badge variant={rel.channel === 'stable' ? 'primary' : 'secondary'}>{rel.channel}</Badge>
                  </Td>
                  <Td className="text-xs text-text-secondary">{rel.minOsVersion}</Td>
                  <Td className="font-mono text-xs text-text-muted">{rel.sha256Checksum.slice(0, 24)}...</Td>
                  <Td>
                    <Badge variant={rel.isPublished ? 'success' : 'default'}>
                      {rel.isPublished ? 'Published' : 'Draft'}
                    </Badge>
                  </Td>
                  <Td className="text-xs text-text-secondary">
                    {rel.publishedAt ? formatShortDate(rel.publishedAt) : '—'}
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </TableWrapper>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Register Agent Release Metadata"
        description="Inserts release metadata into Cloudflare D1 agent_releases table."
      >
        <form onSubmit={handlePublish} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rel-ver">Semver Version</Label>
              <Input id="rel-ver" value={version} onChange={(e) => setVersion(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rel-ch">Channel</Label>
              <Select
                id="rel-ch"
                value={channel}
                onChange={(e) => setChannel(e.target.value as 'stable' | 'beta')}
              >
                <option value="stable">Stable</option>
                <option value="beta">Beta</option>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rel-file">Installer File Name</Label>
            <Input id="rel-file" value={fileName} onChange={(e) => setFileName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rel-url">Download URL</Label>
            <Input id="rel-url" value={downloadUrl} onChange={(e) => setDownloadUrl(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rel-sha">SHA-256 Checksum</Label>
              <Input id="rel-sha" value={sha256Checksum} onChange={(e) => setSha256Checksum(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rel-sig">Ed25519 Signature</Label>
              <Input id="rel-sig" value={signatureBase64} onChange={(e) => setSignatureBase64(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rel-os">Minimum OS</Label>
            <Input id="rel-os" value={minOsVersion} onChange={(e) => setMinOsVersion(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rel-notes">Release Notes</Label>
            <Textarea
              id="rel-notes"
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              placeholder="Describe improvements in this release..."
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={isMandatory}
              onChange={(e) => setIsMandatory(e.target.checked)}
              className="rounded border-border bg-surface text-primary"
            />
            Mark update mandatory on next Agent heartbeat
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Release
            </Button>
          </div>
        </form>
      </Modal>
    </AdminShell>
  );
}
