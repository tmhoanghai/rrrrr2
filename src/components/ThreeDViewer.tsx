import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import {
  Box,
  Code2,
  Download,
  FolderOpen,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { acquireFullscreenLock, releaseFullscreenLock } from '../lib/appStateUtils';
import { getUiExtras } from '../lib/i18nExtended';
import type { Language } from '../types';

export interface ThreeDViewerProps {
  /** URL, data URI, or blob URL pointing to a .obj, .glb, or .gltf file */
  fileUrl?: string;
  /** Raw Wavefront .obj text content */
  objText?: string;
  /** Optional raw .mtl material text */
  mtlText?: string;
  /** Display filename / title */
  filename?: string;
  /** Explicit format hint */
  format?: 'obj' | 'glb' | 'gltf';
  theme?: 'dark' | 'light';
  language?: Language | string;
  height?: number;
}

interface ModelStats {
  meshes: number;
  vertices: number;
  dimensions: [number, number, number];
}

function inferFormat(
  explicit?: 'obj' | 'glb' | 'gltf',
  filename?: string,
  fileUrl?: string,
  objText?: string
): 'obj' | 'glb' | 'gltf' {
  if (explicit) return explicit;
  const probe = `${filename || ''} ${fileUrl || ''}`.toLowerCase();
  if (probe.includes('.glb') || probe.startsWith('data:model/gltf-binary')) return 'glb';
  if (probe.includes('.gltf') || probe.startsWith('data:model/gltf+json')) return 'gltf';
  if (probe.includes('.obj') || Boolean(objText)) return 'obj';
  return 'glb';
}

function decodeBase64DataUriToBuffer(dataUri: string): ArrayBuffer {
  const commaIdx = dataUri.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes.buffer;
}

function countObjectStats(root: THREE.Object3D): ModelStats {
  let meshes = 0;
  let vertices = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      meshes++;
      const pos = mesh.geometry.getAttribute('position');
      if (pos) vertices += pos.count;
    }
  });
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) box.getSize(size);
  return {
    meshes,
    vertices,
    dimensions: [
      Number(size.x.toFixed(2)),
      Number(size.y.toFixed(2)),
      Number(size.z.toFixed(2)),
    ],
  };
}

function normalizeAndPrepareLoadedObject(root: THREE.Object3D, clayFallbackColor = '#cbd5e1'): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(root);

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mesh.geometry && !mesh.geometry.getAttribute('normal')) {
      mesh.geometry.computeVertexNormals();
    }
    const ensureMat = (m: THREE.Material | null | undefined): THREE.Material => {
      if (!m) {
        return new THREE.MeshStandardMaterial({
          color: clayFallbackColor,
          roughness: 0.48,
          metalness: 0.14,
          side: THREE.DoubleSide,
        });
      }
      if ('side' in m) {
        (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      }
      return m;
    };
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(ensureMat);
    } else {
      mesh.material = ensureMat(mesh.material);
    }
  });

  // Scale largest dimension cleanly to ~2.8 world units and center on Y=0..H or origin
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(wrapper);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const targetScale = 2.8 / maxDim;
    root.scale.multiplyScalar(targetScale);
    root.position.sub(center.multiplyScalar(targetScale));
  }

  return wrapper;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.aoMap?.dispose();
        m.dispose();
      }
    }
  });
}

export const ThreeDViewer: React.FC<ThreeDViewerProps> = ({
  fileUrl,
  objText,
  mtlText,
  filename,
  format,
  theme = 'dark',
  language,
  height = 360,
}) => {
  const m3d = getUiExtras(language).model3d;
  const isLight = theme === 'light';

  const [localPayload, setLocalPayload] = useState<{
    fileUrl?: string;
    objText?: string;
    filename?: string;
    format?: 'obj' | 'glb' | 'gltf';
  } | null>(null);

  const activeFileUrl = localPayload?.fileUrl ?? fileUrl;
  const activeObjText = localPayload ? localPayload.objText : objText;
  const activeFilename = localPayload?.filename ?? filename;
  const activeFormat = useMemo(
    () => inferFormat(localPayload?.format ?? format, activeFilename, activeFileUrl, activeObjText),
    [localPayload?.format, format, activeFilename, activeFileUrl, activeObjText]
  );

  const displayTitle = useMemo(() => {
    if (activeFilename && activeFilename.trim()) return activeFilename.trim();
    if (activeFileUrl && !activeFileUrl.startsWith('data:') && !activeFileUrl.startsWith('blob:')) {
      const clean = activeFileUrl.split('/').pop()?.split('?')[0];
      if (clean) return clean;
    }
    return `model.${activeFormat}`;
  }, [activeFilename, activeFileUrl, activeFormat]);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [wireframe, setWireframe] = useState(false);
  const [clayMode, setClayMode] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [stats, setStats] = useState<ModelStats | null>(null);
  const [resolvedObjSource, setResolvedObjSource] = useState<string | undefined>(activeObjText);

  const sceneRef = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    modelGroup?: THREE.Group;
    originalMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
    clayMaterial?: THREE.MeshStandardMaterial;
  }>({ originalMaterials: new Map() });

  const stateRef = useRef({ wireframe, clayMode, autoRotate });
  stateRef.current = { wireframe, clayMode, autoRotate };

  useEffect(() => {
    setResolvedObjSource(activeObjText);
  }, [activeObjText]);

  useEffect(() => {
    if (!isFullscreen) return;
    const lockToken = acquireFullscreenLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseFullscreenLock(lockToken);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Apply shading / wireframe overrides live without rebuilding WebGL context
  const applyMaterialAppearance = useCallback(() => {
    const { modelGroup, originalMaterials, clayMaterial } = sceneRef.current;
    if (!modelGroup) return;
    const { wireframe: wf, clayMode: clay } = stateRef.current;

    modelGroup.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (!originalMaterials.has(mesh)) {
        originalMaterials.set(mesh, mesh.material);
      }
      const orig = originalMaterials.get(mesh)!;

      if (clay && clayMaterial) {
        clayMaterial.wireframe = wf;
        clayMaterial.needsUpdate = true;
        mesh.material = clayMaterial;
      } else {
        mesh.material = orig;
        const list = Array.isArray(orig) ? orig : [orig];
        for (const m of list) {
          if (m && 'wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wf;
            m.needsUpdate = true;
          }
        }
      }
    });
  }, []);

  useEffect(() => {
    applyMaterialAppearance();
  }, [wireframe, clayMode, applyMaterialAppearance]);

  // Mount Three.js studio scene + load model payload
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(m3d.webglError);
      return;
    }

    setWebglError(null);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isLight ? '#f4f4f5' : '#09090b');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = isLight ? 0.72 : 0.85;
    roomEnv.dispose();
    pmrem.dispose();

    const w = Math.max(container.clientWidth, 260);
    const h = Math.max(container.clientHeight, 240);
    renderer.setSize(w, h);

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 100);
    camera.position.set(3.2, 2.2, 4.0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.8;
    controls.maxDistance = 18;
    controls.target.set(0, 0, 0);

    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, isLight ? 0.9 : 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(4.5, 6.5, 5.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.75);
    rimLight.position.set(-4.5, 3.0, -4.5);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(6, 12, isLight ? 0xd4d4d8 : 0x27272a, isLight ? 0xe4e4e7 : 0x18181b);
    grid.position.y = -1.45;
    scene.add(grid);

    const clayMaterial = new THREE.MeshStandardMaterial({
      color: isLight ? '#94a3b8' : '#cbd5e1',
      roughness: 0.52,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });

    sceneRef.current = {
      renderer,
      scene,
      camera,
      controls,
      originalMaterials: new Map(),
      clayMaterial,
    };

    let cancelled = false;
    let activeBlobUrlToRevoke: string | null = null;

    const mountLoadedObject = (rawObj: THREE.Object3D) => {
      if (cancelled) {
        disposeObject3D(rawObj);
        return;
      }
      if (sceneRef.current.modelGroup) {
        scene.remove(sceneRef.current.modelGroup);
        disposeObject3D(sceneRef.current.modelGroup);
      }
      sceneRef.current.originalMaterials.clear();

      const prepared = normalizeAndPrepareLoadedObject(rawObj, isLight ? '#94a3b8' : '#cbd5e1');
      scene.add(prepared);
      sceneRef.current.modelGroup = prepared;
      setStats(countObjectStats(prepared));
      applyMaterialAppearance();

      camera.position.set(3.2, 2.1, 4.0);
      controls.target.set(0, 0, 0);
      controls.update();
      setIsLoading(false);
    };

    const loadModel = async () => {
      if (!activeObjText && !activeFileUrl) {
        setStats(null);
        setLoadError(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      try {
        if (activeFormat === 'obj') {
          const objLoader = new OBJLoader();
          if (mtlText) {
            const mtlLoader = new MTLLoader();
            const materials = mtlLoader.parse(mtlText, '');
            materials.preload();
            objLoader.setMaterials(materials);
          }

          if (activeObjText) {
            const obj = objLoader.parse(activeObjText);
            mountLoadedObject(obj);
            return;
          }

          if (activeFileUrl) {
            if (activeFileUrl.startsWith('data:')) {
              const comma = activeFileUrl.indexOf(',');
              const raw = comma >= 0 ? activeFileUrl.slice(comma + 1) : activeFileUrl;
              const isB64 = activeFileUrl.slice(0, Math.max(0, comma)).includes(';base64');
              const txt = isB64 ? atob(raw) : decodeURIComponent(raw);
              setResolvedObjSource(txt);
              const obj = objLoader.parse(txt);
              mountLoadedObject(obj);
              return;
            }
            const resp = await fetch(activeFileUrl);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const txt = await resp.text();
            setResolvedObjSource(txt);
            const obj = objLoader.parse(txt);
            mountLoadedObject(obj);
            return;
          }
        } else if (activeFileUrl) {
          const gltfLoader = new GLTFLoader();
          if (activeFileUrl.startsWith('data:')) {
            if (activeFileUrl.includes(';base64,')) {
              const buffer = decodeBase64DataUriToBuffer(activeFileUrl);
              gltfLoader.parse(
                buffer,
                '',
                (gltf) => mountLoadedObject(gltf.scene),
                () => {
                  if (!cancelled) {
                    setIsLoading(false);
                    setLoadError(m3d.viewerLoadErr);
                  }
                }
              );
              return;
            }
            const comma = activeFileUrl.indexOf(',');
            const jsonText = decodeURIComponent(comma >= 0 ? activeFileUrl.slice(comma + 1) : activeFileUrl);
            gltfLoader.parse(
              jsonText,
              '',
              (gltf) => mountLoadedObject(gltf.scene),
              () => {
                if (!cancelled) {
                  setIsLoading(false);
                  setLoadError(m3d.viewerLoadErr);
                }
              }
            );
            return;
          }

          gltfLoader.load(
            activeFileUrl,
            (gltf) => mountLoadedObject(gltf.scene),
            undefined,
            () => {
              if (!cancelled) {
                setIsLoading(false);
                setLoadError(m3d.viewerLoadErr);
              }
            }
          );
          return;
        }
      } catch {
        if (!cancelled) {
          setIsLoading(false);
          setLoadError(m3d.viewerLoadErr);
        }
      }
    };

    loadModel();

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nw = Math.max(entry.contentRect.width, 200);
        const nh = Math.max(entry.contentRect.height, 200);
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (stateRef.current.autoRotate && sceneRef.current.modelGroup) {
        sceneRef.current.modelGroup.rotation.y += dt * 0.45;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      if (sceneRef.current.modelGroup) {
        disposeObject3D(sceneRef.current.modelGroup);
      }
      clayMaterial.dispose();
      envTex.dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      renderer.dispose();
      if (activeBlobUrlToRevoke) URL.revokeObjectURL(activeBlobUrlToRevoke);
      container.innerHTML = '';
    };
  }, [activeFileUrl, activeObjText, mtlText, activeFormat, isLight, applyMaterialAppearance, m3d.webglError, m3d.viewerLoadErr]);

  const handleResetView = useCallback(() => {
    const { modelGroup, camera, controls } = sceneRef.current;
    if (modelGroup) {
      modelGroup.rotation.set(0, 0, 0);
    }
    if (camera && controls) {
      camera.position.set(3.2, 2.1, 4.0);
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }, []);

  const handleOpenLocalFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'obj') {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setLocalPayload({
            objText: reader.result,
            filename: file.name,
            format: 'obj',
          });
        }
      };
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setLocalPayload({
            fileUrl: reader.result,
            filename: file.name,
            format: ext === 'gltf' ? 'gltf' : 'glb',
          });
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  }, []);

  const handleDownloadObj = useCallback(() => {
    const slug = displayTitle.replace(/\.[^.]+$/, '') || 'model';
    if (resolvedObjSource) {
      const blob = new Blob([resolvedObjSource], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}.obj`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const target = sceneRef.current.modelGroup;
    if (!target) return;
    try {
      const exporter = new OBJExporter();
      const objStr = exporter.parse(target);
      const blob = new Blob([objStr], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}.obj`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore export error
    }
  }, [displayTitle, resolvedObjSource]);

  const handleDownloadGlb = useCallback(() => {
    const target = sceneRef.current.modelGroup;
    if (!target) return;
    const slug = displayTitle.replace(/\.[^.]+$/, '') || 'model';
    try {
      const exporter = new GLTFExporter();
      exporter.parse(
        target,
        (result) => {
          if (result instanceof ArrayBuffer) {
            const blob = new Blob([result], { type: 'model/gltf-binary' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${slug}.glb`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
        },
        () => {},
        { binary: true }
      );
    } catch {
      // Ignore export error
    }
  }, [displayTitle]);

  const containerCls = isLight
    ? 'bg-white border-gray-200 text-gray-900'
    : 'bg-zinc-950 border-zinc-800 text-zinc-100';

  const btnCls = (active = false) =>
    `inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors ${
      active
        ? isLight
          ? 'bg-zinc-900 text-white border-zinc-900'
          : 'bg-zinc-100 text-zinc-950 border-zinc-100 font-medium'
        : isLight
        ? 'border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        : 'border-zinc-800 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
    }`;

  const viewerNode = (
    <div
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[9990] m-0 w-screen h-[100dvh] rounded-none border-0 flex flex-col'
          : 'my-2.5 rounded-xl border overflow-hidden'
      } ${containerCls}`}
    >
      {/* Minimalist Top Bar — quiet metadata separated by middle dot */}
      <div className="px-3.5 py-2 border-b border-border-color/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Box size={14} className="text-sky-400 shrink-0" />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-xs font-semibold truncate">{displayTitle}</span>
            <span className="text-[11px] text-text-secondary font-mono uppercase">
              · {activeFormat}
              {stats ? ` · ${stats.meshes} mesh · ${stats.vertices.toLocaleString()} v` : ''}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWireframe((v) => !v)}
            className={btnCls(wireframe)}
          >
            <span>{m3d.wireframe}</span>
          </button>

          <button
            type="button"
            onClick={() => setClayMode((v) => !v)}
            className={btnCls(clayMode)}
          >
            <span>{clayMode ? m3d.viewerShadingClay : m3d.viewerShadingTextured}</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className={btnCls(autoRotate)}
            title={m3d.autoRotateTooltip}
          >
            {autoRotate ? <Pause size={11} /> : <Play size={11} />}
            <span>{m3d.rotateBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={btnCls(false)}
            title={m3d.viewerLoadTooltip}
          >
            <FolderOpen size={11} />
            <span>{m3d.viewerLoadFile}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".obj,.glb,.gltf"
            onChange={handleOpenLocalFile}
            className="hidden"
          />

          {resolvedObjSource && (
            <button
              type="button"
              onClick={() => setShowSource((v) => !v)}
              className={btnCls(showSource)}
            >
              <Code2 size={11} />
              <span>{m3d.viewerSourceCode}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadObj}
            className={btnCls(false)}
            title={m3d.exportObjTooltip}
          >
            <Download size={11} />
            <span>{m3d.exportObjBtn}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadGlb}
            className={btnCls(false)}
            title={m3d.exportGlbTooltip}
          >
            <Download size={11} />
            <span>{m3d.exportGlbBtn}</span>
          </button>

          <button
            type="button"
            onClick={handleResetView}
            className={btnCls(false)}
            title={m3d.resetTooltip}
          >
            <RotateCcw size={11} />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className={btnCls(isFullscreen)}
            title={isFullscreen ? m3d.fullscreenExit : m3d.fullscreenEnter}
            aria-label={isFullscreen ? m3d.fullscreenExit : m3d.fullscreenEnter}
          >
            {isFullscreen ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
          </button>
        </div>
      </div>

      {/* Viewport Wrapper */}
      <div
        className={`relative w-full ${isFullscreen ? 'flex-1 min-h-0' : ''}`}
        style={isFullscreen ? undefined : { height }}
      >
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {isLoading && (
          <div
            className="absolute inset-0 flex items-center justify-center text-xs text-zinc-400"
            style={{ backgroundColor: isLight ? 'rgba(244,244,245,0.88)' : 'rgba(9,9,11,0.88)' }}
          >
            {m3d.viewerLoading}
          </div>
        )}

        {(loadError || webglError) && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-xs text-rose-400 bg-zinc-950/95">
            {webglError || loadError}
          </div>
        )}

        {!isLoading && !loadError && !webglError && !activeFileUrl && !activeObjText && (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-xs text-text-secondary">
            {m3d.viewerEmpty}
          </div>
        )}
      </div>

      {showSource && resolvedObjSource && (
        <div
          className={`border-t border-border-color/70 max-h-48 overflow-auto p-3 text-[11px] font-mono whitespace-pre ${
            isLight ? 'bg-gray-50 text-gray-800' : 'bg-zinc-900/70 text-zinc-300'
          }`}
        >
          {resolvedObjSource.slice(0, 8000)}
          {resolvedObjSource.length > 8000 ? '\n...' : ''}
        </div>
      )}
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(viewerNode, document.body);
  }
  return viewerNode;
};

export default ThreeDViewer;
