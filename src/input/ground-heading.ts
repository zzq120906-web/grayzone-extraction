/** +Y 朝上；rightRadians 按玩家视角右转为正，yaw 是 Three.js 绕 +Y 的弧度。 */
export function yawAfterRightTurn(yaw: number, rightRadians: number): number {
  return yaw - rightRadians;
}

/** 相对实际前向的地面方位角：正前为 0，右方为正弧度。dx/dz 为目标减主体的位置。 */
export function bearingToTargetXZ(fx: number, fz: number, dx: number, dz: number): number {
  const right = fx * dz - fz * dx;
  const ahead = fx * dx + fz * dz;
  return right === 0 && ahead === 0 ? 0 : Math.atan2(right, ahead);
}
