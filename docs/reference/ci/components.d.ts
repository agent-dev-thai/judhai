import type * as React from 'react';
export type Agency = 'bma' | 'mea' | 'mwa' | 'doh' | 'police';
export type CaseStatus = 'received' | 'forwarded' | 'progress' | 'done' | 'overdue' | 'stale';
export interface HeaderProps { title?: string; nav?: string[]; current?: number }
export declare function Header(props: HeaderProps): React.ReactElement;
export interface DisclaimerBannerProps { children?: React.ReactNode }
export declare function DisclaimerBanner(props: DisclaimerBannerProps): React.ReactElement;
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { variant?: 'primary' | 'secondary' | 'plain'; size?: 'md' | 'sm'; icon?: 'send' | 'link' | 'ask' | 'report' | 'track' | 'check' | 'search' | 'info' }
export declare function Button(props: ButtonProps): React.ReactElement;
export interface AskBoxProps { placeholder?: string; label?: string; defaultValue?: string; onSubmit?: (text: string) => void }
export declare function AskBox(props: AskBoxProps): React.ReactElement;
export interface SuggestionChipsProps { items: string[]; onPick?: (text: string) => void }
export declare function SuggestionChips(props: SuggestionChipsProps): React.ReactElement;
export interface EntryTileProps { title: string; description: string; icon?: 'ask' | 'report' | 'track'; onClick?: () => void }
export declare function EntryTile(props: EntryTileProps): React.ReactElement;
export interface ChatBubbleProps { from?: 'user' | 'assistant'; streaming?: boolean; children?: React.ReactNode }
export declare function ChatBubble(props: ChatBubbleProps): React.ReactElement;
export interface Source { title: string; agency: string; url?: string }
export interface AnswerCardProps { title?: string; children?: React.ReactNode; sources: Source[]; asOf: string; stale?: boolean; district?: string }
export declare function AnswerCard(props: AnswerCardProps): React.ReactElement;
export interface SplitCase { title: string; agency: Agency; reason: string; eta: string; mock?: boolean }
export interface ReportSplitCardProps { title?: string; summary?: string; cases: SplitCase[]; cta?: string }
export declare function ReportSplitCard(props: ReportSplitCardProps): React.ReactElement;
export interface TimelineStep { label: string; note?: string; date?: string; state?: 'done' | 'current' | 'upcoming' }
export interface CaseTimelineProps { steps: TimelineStep[] }
export declare function CaseTimeline(props: CaseTimelineProps): React.ReactElement;
export interface StatusBadgeProps { status: CaseStatus; children?: React.ReactNode }
export declare function StatusBadge(props: StatusBadgeProps): React.ReactElement;
export interface AgencyTagProps { agency: Agency; long?: boolean }
export declare function AgencyTag(props: AgencyTagProps): React.ReactElement;
export interface DistrictPillProps { name: string }
export declare function DistrictPill(props: DistrictPillProps): React.ReactElement;
export declare function MockTag(): React.ReactElement;
export interface NotFoundCardProps { children?: React.ReactNode; district?: string }
export declare function NotFoundCard(props: NotFoundCardProps): React.ReactElement;
declare global { interface Window { BKK: { Header: typeof Header; DisclaimerBanner: typeof DisclaimerBanner; Button: typeof Button; AskBox: typeof AskBox; SuggestionChips: typeof SuggestionChips; EntryTile: typeof EntryTile; ChatBubble: typeof ChatBubble; AnswerCard: typeof AnswerCard; ReportSplitCard: typeof ReportSplitCard; CaseTimeline: typeof CaseTimeline; StatusBadge: typeof StatusBadge; AgencyTag: typeof AgencyTag; DistrictPill: typeof DistrictPill; MockTag: typeof MockTag; NotFoundCard: typeof NotFoundCard } } }
