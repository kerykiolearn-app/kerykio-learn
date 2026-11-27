import confetti from 'canvas-confetti';

export const triggerSuccessConfetti = () => {
  try {
    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#6366f1', '#a855f7', '#ec4899', '#3b82f6', '#10b981'],
    });
  } catch (err) {
    console.error('Confetti error:', err);
  }
};

export const triggerMasteryConfetti = () => {
  try {
    const end = Date.now() + 1000;
    const colors = ['#f59e0b', '#10b981', '#6366f1'];

    (function frame() {
      confetti({
        particleCount: 3,
        angle: 60,
        spread: 55,
        origin: { x: 0 },
        colors: colors,
      });
      confetti({
        particleCount: 3,
        angle: 120,
        spread: 55,
        origin: { x: 1 },
        colors: colors,
      });

      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    })();
  } catch (err) {
    console.error('Confetti error:', err);
  }
};
