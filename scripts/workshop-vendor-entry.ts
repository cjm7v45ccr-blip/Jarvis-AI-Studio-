import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';

declare global {
  interface Window {
    THREE: typeof THREE;
    OrbitControls: typeof OrbitControls;
    RoomEnvironment: typeof RoomEnvironment;
    STLExporter: typeof STLExporter;
  }
}

window.THREE = THREE;
window.OrbitControls = OrbitControls;
window.RoomEnvironment = RoomEnvironment;
window.STLExporter = STLExporter;
