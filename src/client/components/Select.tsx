import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

type Option = { value: string; label: string };

function measureMenu(trigger: HTMLButtonElement, count: number) {
  const rect = trigger.getBoundingClientRect();
  const dialog = trigger.closest('dialog');
  const bounds = dialog?.getBoundingClientRect();
  const header = dialog?.querySelector('.modal-head')?.getBoundingClientRect();
  const top = Math.max(0, bounds?.top ?? 0, header?.bottom ?? 0);
  const bottom = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight);
  const below = bottom - rect.bottom - 8;
  const above = rect.top - top - 8;
  const flip = below < Math.min(count * 40 + 12, 240) && above > below;
  return { above: flip, height: Math.max(40, Math.min(240, flip ? above : below)) };
}

export function Select({ label, value, options, onChange, disabled = false }: {
  label: string; value: string; options: Option[]; onChange: (value: string) => void; disabled?: boolean;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef({ text: '', time: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState({ above: false, height: 220 });
  const selected = options.findIndex(option => option.value === value);

  function show() {
    if (disabled || !options.length) return;
    setPlacement(measureMenu(trigger.current!, options.length));
    setActive(Math.max(0, selected));
    setOpen(true);
  }
  function choose(index: number) {
    const option = options[index];
    if (option) onChange(option.value);
    setOpen(false);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const reposition = (event: Event) => {
      if (!trigger.current || (event.target instanceof Node && root.current?.querySelector('[role="listbox"]')?.contains(event.target))) return;
      const next = measureMenu(trigger.current, options.length);
      setPlacement(previous => previous.above === next.above && previous.height === next.height ? previous : next);
    };
    document.addEventListener('pointerdown', closeOutside);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, options.length]);
  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); return;
    }
    if (event.key === 'Tab') { setOpen(false); return; }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(active); else show();
      return;
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (!options.length) return;
      if (!open) {
        show();
        if (event.key === 'Home') setActive(0);
        if (event.key === 'End') setActive(options.length - 1);
      } else {
        setActive(i => event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 :
          Math.max(0, Math.min(options.length - 1, i + (event.key === 'ArrowDown' ? 1 : -1))));
      }
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      const query = (now - search.current.time < 700 ? search.current.text : '') + event.key.toLocaleLowerCase();
      search.current = { text: query, time: now };
      const index = options.findIndex(option => option.label.toLocaleLowerCase().startsWith(query));
      if (index >= 0) {
        event.preventDefault();
        if (!open) show();
        setActive(index);
      }
    }
  }
  useEffect(() => {
    if (!open) return;
    const option = document.getElementById(id + '-option-' + active);
    const menu = document.getElementById(id + '-list');
    if (!option || !menu) return;
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
  }, [active, id, open]);

  return <div className={'select-field' + (open ? ' is-open' : '')} ref={root}>
    <label className="field-label" id={id + '-label'} htmlFor={id + '-trigger'}>{label}</label>
    <div className="select-control">
    <button ref={trigger} id={id + '-trigger'} type="button" className={'select-trigger' + (open ? ' is-open' : '')}
      role="combobox" aria-labelledby={id + '-label'} aria-expanded={open} aria-haspopup="listbox"
      aria-controls={open ? id + '-list' : undefined} aria-activedescendant={open ? id + '-option-' + active : undefined}
      disabled={disabled || !options.length} onKeyDown={keyDown} onBlur={() => setOpen(false)}
      onClick={() => open ? setOpen(false) : show()}>
      <span>{options[selected]?.label ?? 'Нет вариантов'}</span>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7 5 5 5-5"/></svg>
    </button>
    {open && <div id={id + '-list'} className={'select-menu' + (placement.above ? ' above' : '')}
      role="listbox" aria-labelledby={id + '-label'} style={{ maxHeight: placement.height }}>
      {options.map((option, index) => <div key={option.value} id={id + '-option-' + index} role="option"
        aria-selected={option.value === value} className={'select-option' + (index === active ? ' active' : '')}
        onMouseDown={event => event.preventDefault()} onMouseMove={() => setActive(index)} onClick={() => choose(index)}>
        <span>{option.label}</span><svg className="select-check" viewBox="0 0 20 20" aria-hidden="true">
          {option.value === value && <path d="m4 10 4 4 8-8"/>}
        </svg>
      </div>)}
    </div>}
    </div>
  </div>;
}
