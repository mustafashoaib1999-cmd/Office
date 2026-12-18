import { describe, expect, it } from 'vitest';
import { nativePinch, registerZoom } from './zoom';
import { useWorkspace } from '../state/workspace';

describe('native (Linux) pinch', () => {
  it('scales from the zoom at the start of the gesture and stops at the limits', () => {
    let z = 100;
    useWorkspace.setState({ module: 'docs' });
    const off = registerZoom('docs', { get: () => z, set: (v) => (z = v), reset: () => (z = 100), min: 25, max: 400 });
    nativePinch({ phase: 'begin', scale: 1, x: 0, y: 0 });
    nativePinch({ phase: 'change', scale: 1.5, x: 0, y: 0 });
    expect(z).toBe(150);
    nativePinch({ phase: 'change', scale: 1.2, x: 0, y: 0 });
    expect(z).toBe(120); // relative to the start, not cumulative
    nativePinch({ phase: 'change', scale: 10, x: 0, y: 0 });
    expect(z).toBe(400);
    nativePinch({ phase: 'end', scale: 1, x: 0, y: 0 });
    nativePinch({ phase: 'begin', scale: 1, x: 0, y: 0 });
    nativePinch({ phase: 'change', scale: 0.5, x: 0, y: 0 });
    expect(z).toBe(200);
    off();
  });
});
