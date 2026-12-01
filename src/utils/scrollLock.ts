let lockCount = 0;
let lenisInstance: { stop: () => void; start: () => void } | null = null;
let previousHtmlOverflow = '';

export function setLenisInstance(instance: { stop: () => void; start: () => void } | null) {
  lenisInstance = instance;
  if (instance && lockCount > 0) {
    instance.stop();
  }
}

export function lockScroll() {
  if (lockCount === 0) {
    previousHtmlOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    lenisInstance?.stop();
  }
  lockCount += 1;
}

export function unlockScroll() {
  if (lockCount === 0) return;
  lockCount -= 1;
  if (lockCount === 0) {
    document.documentElement.style.overflow = previousHtmlOverflow;
    lenisInstance?.start();
  }
}
