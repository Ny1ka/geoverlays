import { RANK_NAMES } from '../shared/ranks';
import type { Rank } from '../shared/types';

const DURATION = 1000;
const SWAP_AT = 0.25;
const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const NUMBERS = /([+\u2212]?)(\d[\d,]*)/g;
const TEXTS = ['.rating, .ring-rating', '.change', '.record', '.tier, .classic .bottom > span:not(.record)'];
const PICTURES = ['.avatar img', '.flag', '.name'];
const running = new WeakMap<HTMLElement, () => void>();

export function rankRose(previous: Rank | null, next: Rank | null) {
  const previousIndex = RANK_NAMES.indexOf(previous?.rankName ?? '');
  const nextIndex = RANK_NAMES.indexOf(next?.rankName ?? '');
  return previousIndex >= 0 && nextIndex >= 0 && nextIndex < previousIndex;
}

export function textBetween(from: string, to: string, progress: number) {
  const toValue = (sign: string, digits: string) => Number(digits.replaceAll(',', '')) * (sign === '\u2212' ? -1 : 1);
  const starts = [...from.matchAll(NUMBERS)].map(([, sign, digits]) => toValue(sign, digits));
  const ends = [...to.matchAll(NUMBERS)];
  if (!ends.length || starts.length !== ends.length) return null;
  let index = 0;
  return to.replace(NUMBERS, (_, sign: string, digits: string) => {
    const start = starts[index++];
    const value = Math.round(start + (toValue(sign, digits) - start) * progress);
    return `${sign ? (value < 0 ? '\u2212' : '+') : ''}${Math.abs(value).toLocaleString('en-US')}`;
  });
}

function readCard(host: HTMLElement) {
  const styleOf = (element: Element | null) => {
    if (!element) return null;
    const { color, width, height, marginTop, borderColor, boxShadow, opacity } = getComputedStyle(element);
    return { color, width, height, marginTop, borderColor, boxShadow, opacity };
  };
  const line = host.querySelector('.graph polyline')?.getAttribute('points') ?? '';
  return {
    card: styleOf(host.querySelector('.card')),
    texts: TEXTS.map((selector) => {
      const element = host.querySelector<HTMLElement>(selector);
      return { element, text: element?.textContent ?? '', style: styleOf(element) };
    }),
    pictures: PICTURES.map((selector) => {
      const element = host.querySelector<HTMLElement>(selector);
      return { element, content: element?.getAttribute('src') ?? element?.textContent };
    }),
    icon: host.querySelector<HTMLImageElement>('.rank-icon')?.getAttribute('src') ?? '',
    line,
    points: line.split(' ').map((point) => point.split(',').map(Number)),
    dots: [...host.querySelectorAll('.dot')].map(styleOf),
    pills: [...host.querySelectorAll('.pill:not(.empty)')].map(styleOf),
  };
}

export function animateCard(host: HTMLElement, draw: () => void, { newGames, rose, onFrame }: { newGames: number; rose: boolean; onFrame: () => void }) {
  const before = readCard(host);
  running.get(host)?.();
  draw();
  onFrame();
  const card = host.querySelector<HTMLElement>('.card');
  if (!before.card || !card || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const after = readCard(host);
  const timing = { duration: DURATION, easing: EASING };
  const steps: ((progress: number, isSwapped: boolean) => void)[] = [];
  const endings: (() => void)[] = [];

  after.texts.forEach(({ element, text, style }, index) => {
    const previous = before.texts[index];
    if (!element || !style) return;
    if (!previous.style) {
      element.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      return;
    }
    element.animate([{ color: previous.style.color, marginTop: previous.style.marginTop }, { color: style.color, marginTop: style.marginTop }], timing);
    if (previous.text === text) return;

    const isCounting = textBetween(previous.text, text, 0) !== null;
    const startWidth = parseFloat(previous.style.width);
    const endWidth = parseFloat(style.width);
    const keepsWidth = element.matches('.ring-rating');
    steps.push((progress, isSwapped) => {
      element.textContent = isCounting ? textBetween(previous.text, text, progress) : isSwapped ? text : previous.text;
      if (!keepsWidth) element.style.width = `${startWidth + (endWidth - startWidth) * progress}px`;
    });
    endings.push(() => {
      element.textContent = text;
      element.style.width = '';
    });
    if (!isCounting) {
      element.animate([
        { opacity: 1, transform: 'none', easing: 'ease-in' },
        { opacity: 0, transform: 'translateY(-6px)', offset: SWAP_AT },
        { opacity: 0, transform: 'translateY(6px)', offset: SWAP_AT, easing: 'ease-out' },
        { opacity: 1, transform: 'none', offset: 0.7 },
        { opacity: 1, transform: 'none' },
      ], DURATION);
    } else if (element.matches('.change')) {
      element.animate([{ transform: 'scale(1)', easing: 'ease-out' }, { transform: 'scale(1.14)', offset: 0.25, easing: 'ease-in-out' }, { transform: 'scale(1)' }], DURATION);
    }
  });

  after.pictures.forEach(({ element, content }, index) => {
    if (element && content !== before.pictures[index].content) element.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  });

  const icon = host.querySelector<HTMLImageElement>('.rank-icon');
  if (icon && !before.icon) icon.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  if (icon && before.icon && before.icon !== after.icon) {
    const nextIcon = new Image();
    nextIcon.src = after.icon;
    const showIcon = (source: string) => {
      if (icon.getAttribute('src') !== source) icon.src = source;
    };
    steps.push((_, isSwapped) => showIcon(isSwapped ? after.icon : before.icon));
    endings.push(() => showIcon(after.icon));
    icon.animate([
      { opacity: 1, transform: 'scale(1)', filter: 'drop-shadow(0 0 0 transparent)', easing: 'ease-in' },
      { opacity: 0, transform: 'scale(0.75)', filter: 'drop-shadow(0 0 0 transparent)', offset: SWAP_AT, easing: 'ease-out' },
      { opacity: 1, transform: `scale(${rose ? 1.14 : 1})`, filter: rose ? 'drop-shadow(0 0 9px var(--tier))' : 'drop-shadow(0 0 0 transparent)', offset: 0.6, easing: 'ease-in-out' },
      { opacity: 1, transform: 'scale(1)', filter: 'drop-shadow(0 0 0 transparent)' },
    ], DURATION);
  }

  const { borderColor, boxShadow } = after.card!;
  const hasBackground = boxShadow !== 'none';
  const glow = rose && hasBackground ? [{ boxShadow: '0 0 20px var(--tier), inset 0 1px 0 rgba(255, 255, 255, 0.12)', offset: 0.45 }] : [];
  card.animate([{ borderColor: before.card.borderColor, boxShadow: before.card.boxShadow }, ...glow, { borderColor, boxShadow }], { duration: DURATION, easing: 'ease-in-out' });
  if (rose && hasBackground) {
    const shine = document.createElement('div');
    shine.className = 'shine';
    card.append(shine);
    shine.animate([{ backgroundPosition: '100% 0' }, { backgroundPosition: '0% 0' }], { duration: DURATION, easing: 'ease-in-out', fill: 'forwards' });
    endings.push(() => shine.remove());
  }

  if (newGames) {
    host.querySelector('.ring > svg')?.animate([{ transform: `rotate(${72 * newGames}deg)` }, { transform: 'rotate(0deg)' }], timing);
    for (const arc of [...host.querySelectorAll('.ring circle')].slice(1).slice(-newGames - 1)) {
      arc.animate([{ strokeDasharray: '0 239', strokeOpacity: 0 }, { strokeOpacity: 1, offset: 0.4 }, { strokeDasharray: '33 206', strokeOpacity: 1 }], timing);
    }
  }

  const line = host.querySelector('.graph polyline');
  if (line && before.line && (newGames || before.line !== after.line)) {
    const dropped = Math.max(0, before.dots.length + newGames - after.dots.length);
    const dots = [...host.querySelectorAll<HTMLElement>('.dot')];
    const leaving = (before.dots.length ? before.points.length - before.dots.length - 1 : 0) + dropped;
    const paths = [
      ...before.points.slice(0, leaving).map((start) => ({ start, end: after.points[0] })),
      ...after.points.map((end, index) => ({ start: before.points[Math.min(index + leaving, before.points.length - 1)], end })),
    ];
    const droppedPaths = paths.length - after.points.length;
    const moveLine = (progress: number) => {
      const points = paths.map(({ start, end }) => [0, 1].map((axis) => start[axis] + (end[axis] - start[axis]) * progress));
      line.setAttribute('points', points.map((point) => point.join(',')).join(' '));
      dots.forEach((dot, index) => {
        const [left, top] = points[droppedPaths + index + 1];
        dot.style.left = `${left}%`;
        dot.style.top = `${top}px`;
      });
    };
    steps.push(moveLine);
    endings.push(() => {
      moveLine(1);
      line.setAttribute('points', after.line);
    });
    dots.forEach((dot, index) => {
      const previous = before.dots[index + dropped];
      const next = after.dots[index]!;
      if (previous) dot.animate([{ width: previous.width, height: previous.height, boxShadow: previous.boxShadow }, { width: next.width, height: next.height, boxShadow: next.boxShadow }], timing);
      else dot.animate([{ transform: 'translate(-50%, -50%) scale(0)' }, { transform: 'translate(-50%, -50%) scale(1)' }], timing);
    });
  }

  if (newGames) {
    const dropped = Math.max(0, before.pills.length + newGames - after.pills.length);
    host.querySelectorAll('.pill:not(.empty)').forEach((pill, index) => {
      const previous = before.pills[index + dropped];
      const next = after.pills[index]!;
      if (previous) pill.animate([{ transform: `translateX(calc(${dropped} * (100% + 5px)))`, opacity: previous.opacity, boxShadow: previous.boxShadow }, { transform: 'translateX(0)', opacity: next.opacity, boxShadow: next.boxShadow }], timing);
      else pill.animate([{ transform: 'scaleX(0)', transformOrigin: 'right' }, { transform: 'scaleX(1)', transformOrigin: 'right' }], timing);
    });
  }

  const startedAt = performance.now();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    running.delete(host);
  };
  const finish = () => {
    stop();
    endings.forEach((end) => end());
    onFrame();
  };
  const timer = setTimeout(finish, DURATION + 200);
  running.set(host, stop);
  const drawFrame = () => {
    if (!card.isConnected) return;
    const time = (performance.now() - startedAt) / DURATION;
    if (time >= 1) {
      finish();
      return;
    }
    steps.forEach((step) => step(1 - (1 - time) ** 3, time >= SWAP_AT));
    onFrame();
    frame = requestAnimationFrame(drawFrame);
  };
  drawFrame();
}
