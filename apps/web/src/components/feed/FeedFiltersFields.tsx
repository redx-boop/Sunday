import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CATEGORY_META, CATEGORY_ORDER } from '@/lib/journal';
import type { AuthorFilter, Category } from '@/types/api';

export interface FilterDraft {
  category?: Category;
  authorId?: string;
  from?: string;
  to?: string;
}

interface FeedFiltersFieldsProps {
  value: FilterDraft;
  authors: AuthorFilter[];
  onChange: (patch: Partial<FilterDraft>) => void;
  idPrefix: string;
}

export function FeedFiltersFields({ value, authors, onChange, idPrefix }: FeedFiltersFieldsProps) {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-subject`}>Subject</Label>
        <Select
          value={value.category ?? 'all'}
          onValueChange={(next) => onChange({ category: next === 'all' ? undefined : (next as Category) })}
        >
          <SelectTrigger id={`${idPrefix}-subject`} aria-label="Filter by subject">
            <SelectValue placeholder="All subjects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All subjects</SelectItem>
            {CATEGORY_ORDER.map((category) => (
              <SelectItem key={category} value={category}>
                {CATEGORY_META[category].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-author`}>Storyteller</Label>
        <Select value={value.authorId ?? 'all'} onValueChange={(next) => onChange({ authorId: next === 'all' ? undefined : next })}>
          <SelectTrigger id={`${idPrefix}-author`} aria-label="Filter by storyteller">
            <SelectValue placeholder="Everyone" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            {authors.map((author) => (
              <SelectItem key={author.id} value={author.id}>
                {author.fullName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium leading-none text-foreground/85">Date written</legend>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-from`} className="text-xs font-normal text-muted-foreground">
              From
            </Label>
            <Input
              id={`${idPrefix}-from`}
              type="date"
              value={value.from ?? ''}
              onChange={(event) => onChange({ from: event.target.value || undefined })}
              className="h-11 px-2.5 text-[13px]"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-to`} className="text-xs font-normal text-muted-foreground">
              To
            </Label>
            <Input
              id={`${idPrefix}-to`}
              type="date"
              value={value.to ?? ''}
              onChange={(event) => onChange({ to: event.target.value || undefined })}
              className="h-11 px-2.5 text-[13px]"
            />
          </div>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground/80">Dates follow this device’s time zone.</p>
      </fieldset>
    </div>
  );
}
