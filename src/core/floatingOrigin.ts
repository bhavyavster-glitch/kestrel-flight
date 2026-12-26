import { Vector3 } from 'three';

/**
 * Floating Origin manager.
 * Keeps rendered scene coordinates centered near (0, 0, 0) to eliminate
 * 32-bit float jitter at large world distances (100+ km).
 */
export class FloatingOrigin {
  /** Double-precision world offset of the current rendering origin. */
  public readonly origin = new Vector3(0, 0, 0);
  public shiftCount = 0;

  /**
   * Checks whether `targetWorldPos` is further than `threshold` metres
   * from the current origin horizontally. If so, snaps origin to the nearest
   * grid multiple and returns the delta shift so callers can adjust world props/shaders.
   */
  public recenterIfNeeded(
    targetWorldPos: Vector3,
    enabled: boolean,
    thresholdM: number,
  ): { shifted: boolean; delta: Vector3 } {
    const delta = new Vector3(0, 0, 0);
    if (!enabled) {
      if (this.origin.lengthSq() > 0) {
        delta.copy(this.origin); // restore to 0
        this.origin.set(0, 0, 0);
        this.shiftCount++;
        return { shifted: true, delta };
      }
      return { shifted: false, delta };
    }

    const dx = targetWorldPos.x - this.origin.x;
    const dz = targetWorldPos.z - this.origin.z;
    if (Math.hypot(dx, dz) > thresholdM) {
      const snapX = Math.floor(dx / 500) * 500;
      const snapZ = Math.floor(dz / 500) * 500;
      this.origin.x += snapX;
      this.origin.z += snapZ;
      delta.set(snapX, 0, snapZ);
      this.shiftCount++;
      return { shifted: true, delta };
    }
    return { shifted: false, delta };
  }

  public worldToLocal(worldPos: Vector3, out: Vector3): Vector3 {
    return out.set(
      worldPos.x - this.origin.x,
      worldPos.y - this.origin.y,
      worldPos.z - this.origin.z,
    );
  }
}
