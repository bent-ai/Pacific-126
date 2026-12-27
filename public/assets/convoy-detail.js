// The shared exterior contains the dark cups, projectors, LED arrays, clear lens,
// brake calipers and trim as separate surfaces. Keep garage and world finishes aligned.
export function detailGT3(T, model) {
  for (const mesh of model.children) {
    if (!mesh.name.startsWith('Near') || !mesh.isMesh) continue;
    const material = mesh.material;
    switch (mesh.name.slice(4)) {
      case 'Lens':
        Object.assign(material, {
          transparent: true, opacity: .15, depthWrite: false, side: T.FrontSide,
          roughness: .075, metalness: .24
        });
        break;
      case 'Shell':
        material.roughness = .21;
        material.metalness = .23;
        break;
      case 'Bright':
        material.roughness = .19;
        material.metalness = .56;
        break;
      case 'LampCup':
        material.roughness = .32;
        material.metalness = .32;
        break;
      case 'Light':
        material.emissive.setHex(0xc9e6ff);
        material.emissiveIntensity = 2.3;
        material.roughness = .12;
        break;
      case 'Brake':
        material.emissive.setHex(0xff0c01);
        material.emissiveIntensity = .34;
        material.roughness = .19;
        break;
      case 'PlateLetter':
        material.roughness = .55;
        break;
      case 'Details':
        material.roughness = .57;
        break;
      default:
        if (mesh.name.startsWith('NearWheel')) {
          material.roughness = .42;
          material.metalness = .36;
        }
    }
  }
}
