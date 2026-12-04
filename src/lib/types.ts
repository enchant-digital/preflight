export type Client = { id: string; name: string; website: string | null; created_at: string; slack_channel?: string | null; share_slug?: string; workspace_id?: string };
export type FlightStatus = 'in_review' | 'changes' | 'cleared';
export type Flight = {
  id: string; client_id: string; title: string; kind: 'website' | 'upload';
  url: string | null; file_url: string | null; file_type: string | null;
  status: FlightStatus; deadline: string | null; version: number; share_slug: string;
  guests_paused: boolean; created_at: string; updated_at: string;
  clickup_task_id?: string | null; clickup_team_id?: string | null; clickup_task_url?: string | null;
  figma_url?: string | null; figma_url_mobile?: string | null; figma_file_key?: string | null; figma_node_desktop?: string | null; figma_node_mobile?: string | null; slack_channel?: string | null;
  check_count?: number; open_count?: number;
};
export type CheckStatus = 'open' | 'in_progress' | 'in_review' | 'cleared';
export type Reply = { id: string; check_id: string; body: string | null; voice_url: string | null; transcript: string | null; author_name: string; visibility: string; created_at: string };
export type Check = {
  id: string; flight_id: string; number: number; page_path: string | null;
  x: number | null; y: number | null; anchor: 'doc' | 'viewport' | 'image'; selector: string | null;
  body: string | null; status: CheckStatus; assignee: string | null; author_name: string;
  visibility: 'everyone' | 'team'; voice_url: string | null; voice_seconds: number | null; transcript: string | null;
  attachment_url: string | null; device: string | null; viewport: string | null; version: number; created_at: string;
  replies?: Reply[];
};
export type Approval = { id: string; flight_id: string; reviewer_name: string; reviewer_email: string | null; state: 'waiting' | 'go' | 'nogo'; updated_at: string };

export const STATUS_LABEL: Record<string, string> = {
  open: 'Open', in_progress: 'In progress', in_review: 'In review', cleared: 'Cleared', changes: 'Changes needed',
};
