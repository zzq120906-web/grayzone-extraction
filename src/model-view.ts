import { Box3, Group, Vector3, type Object3D } from 'three';

/** 在挂入世界前装配单个模型实例。root 管世界位姿，pose 的局部原点就是动作支点。 */
export function createModelView(
  model: Object3D,
  options: {
    size: { axis: 'height' | 'width' | 'length'; meters: number };
    anchor: 'bottom' | 'center';
    upAxis: 'y' | 'z';
    yaw: number; // 素材朝向适配到本地 +X 的弧度值
  },
): { root: Group; pose: Group } {
  const root = new Group();
  const pose = new Group();
  const basis = new Group();
  root.add(pose);
  pose.add(basis);
  basis.add(model);
  basis.rotation.y = options.yaw;
  if (options.upAxis === 'z') basis.rotateX(-Math.PI / 2);

  const box = new Box3().setFromObject(basis, true);
  const size = box.getSize(new Vector3());
  const extent = options.size.axis === 'height' ? size.y : options.size.axis === 'length' ? size.x : size.z;
  const scale = options.size.meters / extent;
  if (!(extent > 0 && scale > 0 && Number.isFinite(scale))) {
    throw new Error(`Invalid model extent or target size: ${model.name} (${extent}, ${options.size.meters})`);
  }
  basis.scale.setScalar(scale);
  box.getCenter(basis.position);
  if (options.anchor === 'bottom') basis.position.y = box.min.y;
  basis.position.multiplyScalar(-scale);
  return { root, pose };
}
