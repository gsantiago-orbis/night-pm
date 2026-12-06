import { Check } from '@phosphor-icons/react';
import type { Icon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';

interface CopyButtonProps {
  icon: Icon;
  label: string;
  copied: boolean;
  onCopy: () => void;
}

export function CopyButton({ icon: Glyph, label, copied, onCopy }: CopyButtonProps) {
  const text = copied ? 'Copied' : label;
  return (
    <Button variant="ghost" size="icon" className="h-6 w-6" title={text} aria-label={text} onClick={onCopy}>
      {copied ? <Check size={13} className="text-tone-green" /> : <Glyph size={13} />}
    </Button>
  );
}
