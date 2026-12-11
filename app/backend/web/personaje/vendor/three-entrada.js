// Lo que escena.js usa de Three.js. vendor/three.min.js se arma desde este archivo, con three@0.187.0 de npm:
//   npx esbuild vendor/three-entrada.js --bundle --minify --format=esm --legal-comments=inline --outfile=vendor/three.min.js
// (ver LEEME.md, «Three.js»). Solo entra lo que está aquí; el aviso de licencia va en vendor/LICENSE-three.txt.
export {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, LatheGeometry, SphereGeometry, CylinderGeometry,
  BoxGeometry, PlaneGeometry, CircleGeometry, RingGeometry, TorusGeometry, CapsuleGeometry, ShapeGeometry,
  Shape, MeshPhongMaterial, MeshBasicMaterial, CanvasTexture, Vector2, Vector3, Color, HemisphereLight,
  DirectionalLight, SRGBColorSpace, PCFShadowMap, DoubleSide,
} from 'three';
