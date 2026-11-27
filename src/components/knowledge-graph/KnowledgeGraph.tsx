import React, { useState, useEffect, useRef } from 'react';
import { KnowledgeGraphData, GraphNode } from '../../types';
import { aiEngine } from '../../services/aiEngine';
import { PREDEFINED_GRAPHS } from '../../services/knowledgeDatabase';
import { NodeDetailModal } from './NodeDetailModal';
import {
  Sparkles,
  ZoomIn,
  ZoomOut,
  RotateCcw
} from 'lucide-react';

interface KnowledgeGraphProps {
  onIncrementXP: (amount: number) => void;
  onIncrementConcepts: () => void;
  masteredNodeIds: string[];
}

export const KnowledgeGraph: React.FC<KnowledgeGraphProps> = ({
  onIncrementXP,
  onIncrementConcepts,
  masteredNodeIds
}) => {
  const [selectedTopicKey, setSelectedTopicKey] = useState<string>('algorytmy-grafowe');
  const [customTopicInput, setCustomTopicInput] = useState<string>('');
  const [graphData, setGraphData] = useState<KnowledgeGraphData>(PREDEFINED_GRAPHS['algorytmy-grafowe']);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Zoom & Pan state
  const [scale, setScale] = useState<number>(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const isDraggingCanvas = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const draggedNode = useRef<GraphNode | null>(null);

  // Colors for categories
  const categoryColors: Record<string, { fill: string; stroke: string; glow: string }> = {
    core: { fill: '#4f46e5', stroke: '#818cf8', glow: 'rgba(79, 70, 229, 0.4)' },
    concept: { fill: '#9333ea', stroke: '#c084fc', glow: 'rgba(147, 51, 234, 0.4)' },
    application: { fill: '#0891b2', stroke: '#22d3ee', glow: 'rgba(8, 145, 178, 0.4)' },
    prerequisite: { fill: '#d97706', stroke: '#fbbf24', glow: 'rgba(217, 119, 6, 0.4)' }
  };

  // Initialize node positions
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const width = canvas.width;
    const height = canvas.height;
    const numNodes = graphData.nodes.length;

    // Distribute nodes in a circle initially
    graphData.nodes.forEach((node, i) => {
      if (node.x === undefined || node.y === undefined) {
        const angle = (i / numNodes) * 2 * Math.PI;
        const radius = Math.min(width, height) * 0.32;
        node.x = width / 2 + radius * Math.cos(angle);
        node.y = height / 2 + radius * Math.sin(angle);
        node.vx = 0;
        node.vy = 0;
      }
    });

    // Reset view
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [graphData]);

  // Physics animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let isRunning = true;

    const simulate = () => {
      if (!isRunning) return;

      const width = canvas.width;
      const height = canvas.height;
      const nodes = graphData.nodes;
      const links = graphData.links;

      // 1. Repulsion between nodes (Coulomb force)
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const n1 = nodes[i];
          const n2 = nodes[j];
          if (!n1.x || !n1.y || !n2.x || !n2.y) continue;

          const dx = n2.x - n1.x;
          const dy = n2.y - n1.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const minDist = 140;

          if (dist < 400) {
            const force = (minDist * minDist) / (dist * dist);
            const fx = (dx / dist) * force * 0.8;
            const fy = (dy / dist) * force * 0.8;

            if (draggedNode.current !== n1) {
              n1.vx = (n1.vx || 0) - fx;
              n1.vy = (n1.vy || 0) - fy;
            }
            if (draggedNode.current !== n2) {
              n2.vx = (n2.vx || 0) + fx;
              n2.vy = (n2.vy || 0) + fy;
            }
          }
        }
      }

      // 2. Attraction along links (Hooke's law)
      links.forEach((link) => {
        const source = nodes.find((n) => n.id === link.source);
        const target = nodes.find((n) => n.id === link.target);
        if (!source || !target || !source.x || !source.y || !target.x || !target.y) return;

        const dx = target.x - source.x;
        const dy = target.y - source.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const idealDist = 160;
        const springForce = (dist - idealDist) * 0.03;

        const fx = (dx / dist) * springForce;
        const fy = (dy / dist) * springForce;

        if (draggedNode.current !== source) {
          source.vx = (source.vx || 0) + fx;
          source.vy = (source.vy || 0) + fy;
        }
        if (draggedNode.current !== target) {
          target.vx = (target.vx || 0) - fx;
          target.vy = (target.vy || 0) - fy;
        }
      });

      // 3. Center gravity force
      const cx = width / 2;
      const cy = height / 2;
      nodes.forEach((n) => {
        if (!n.x || !n.y) return;
        const cdx = cx - n.x;
        const cdy = cy - n.y;
        if (draggedNode.current !== n) {
          n.vx = (n.vx || 0) + cdx * 0.005;
          n.vy = (n.vy || 0) + cdy * 0.005;
        }
      });

      // 4. Update positions with damping
      nodes.forEach((n) => {
        if (draggedNode.current === n) return;
        n.vx = (n.vx || 0) * 0.85;
        n.vy = (n.vy || 0) * 0.85;
        n.x = (n.x || 0) + (n.vx || 0);
        n.y = (n.y || 0) + (n.vy || 0);

        // Clamp to screen padding
        n.x = Math.max(60, Math.min(width - 60, n.x));
        n.y = Math.max(60, Math.min(height - 60, n.y));
      });

      // 5. Draw
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.translate(offset.x, offset.y);
      ctx.scale(scale, scale);

      // Draw links
      links.forEach((link) => {
        const source = nodes.find((n) => n.id === link.source);
        const target = nodes.find((n) => n.id === link.target);
        if (!source?.x || !source?.y || !target?.x || !target?.y) return;

        // Line
        ctx.beginPath();
        ctx.moveTo(source.x, source.y);
        ctx.lineTo(target.x, target.y);
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.4)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Relation label
        const mx = (source.x + target.x) / 2;
        const my = (source.y + target.y) / 2;
        ctx.font = '10px sans-serif';
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(link.relation, mx, my - 6);
      });

      // Draw nodes
      nodes.forEach((node) => {
        if (!node.x || !node.y) return;
        const style = categoryColors[node.category] || categoryColors.concept;
        const radius = node.category === 'core' ? 32 : 26;
        const isMastered = masteredNodeIds.includes(node.id);

        // Glow
        ctx.beginPath();
        ctx.arc(node.x, node.y, radius + 4, 0, 2 * Math.PI);
        ctx.fillStyle = style.glow;
        ctx.fill();

        // Node Circle
        ctx.beginPath();
        ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI);
        ctx.fillStyle = style.fill;
        ctx.fill();
        ctx.lineWidth = isMastered ? 3 : 2;
        ctx.strokeStyle = isMastered ? '#10b981' : style.stroke;
        ctx.stroke();

        // Node Label
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Wrap label if long
        const words = node.label.split(' ');
        if (words.length > 2) {
          ctx.fillText(words.slice(0, 2).join(' '), node.x, node.y - 6);
          ctx.fillText(words.slice(2).join(' '), node.x, node.y + 7);
        } else {
          ctx.fillText(node.label, node.x, node.y);
        }

        // Mastered icon indicator
        if (isMastered) {
          ctx.beginPath();
          ctx.arc(node.x + radius - 4, node.y - radius + 4, 7, 0, 2 * Math.PI);
          ctx.fillStyle = '#10b981';
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 9px sans-serif';
          ctx.fillText('✓', node.x + radius - 4, node.y - radius + 4);
        }
      });

      ctx.restore();

      animationFrameRef.current = requestAnimationFrame(simulate);
    };

    simulate();

    return () => {
      isRunning = false;
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [graphData, scale, offset, masteredNodeIds]);

  // Mouse interaction: Drag nodes & Pan canvas
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mouseX = (e.clientX - rect.left - offset.x) / scale;
    const mouseY = (e.clientY - rect.top - offset.y) / scale;

    // Check if clicked a node
    for (const node of graphData.nodes) {
      if (!node.x || !node.y) continue;
      const dx = mouseX - node.x;
      const dy = mouseY - node.y;
      const radius = node.category === 'core' ? 32 : 26;
      if (Math.sqrt(dx * dx + dy * dy) <= radius) {
        draggedNode.current = node;
        return;
      }
    }

    // Otherwise pan canvas
    isDraggingCanvas.current = true;
    dragStart.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (draggedNode.current) {
      const rect = canvas.getBoundingClientRect();
      draggedNode.current.x = (e.clientX - rect.left - offset.x) / scale;
      draggedNode.current.y = (e.clientY - rect.top - offset.y) / scale;
    } else if (isDraggingCanvas.current) {
      setOffset({
        x: e.clientX - dragStart.current.x,
        y: e.clientY - dragStart.current.y
      });
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (draggedNode.current) {
      const rect = canvas.getBoundingClientRect();
      const mouseX = (e.clientX - rect.left - offset.x) / scale;
      const mouseY = (e.clientY - rect.top - offset.y) / scale;
      const dx = mouseX - (draggedNode.current.x || 0);
      const dy = mouseY - (draggedNode.current.y || 0);

      // If barely moved, count as click to open modal
      if (Math.sqrt(dx * dx + dy * dy) < 5) {
        setSelectedNode(draggedNode.current);
      }
      draggedNode.current = null;
    }
    isDraggingCanvas.current = false;
  };

  const handleGenerateCustomTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTopicInput.trim() || isGenerating) return;

    setIsGenerating(true);
    try {
      const generated = await aiEngine.generateKnowledgeGraph(
        customTopicInput.trim(),
        'informatyka'
      );
      setGraphData(generated);
      onIncrementXP(30);
    } catch (err) {
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectPreset = (key: string) => {
    setSelectedTopicKey(key);
    if (PREDEFINED_GRAPHS[key]) {
      setGraphData(PREDEFINED_GRAPHS[key]);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn max-w-6xl mx-auto">
      {/* Pasek kontrolny grafu */}
      <div className="bg-slate-900/60 p-4 sm:p-5 rounded-2xl border border-slate-800 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-xl font-bold text-white">Interaktywny Graf Wiedzy</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20 font-medium">
              Ontologia & Fizyka
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Kliknij na dowolny węzeł, aby otworzyć fiszkę i sprawdzić definicję. Przeciągaj węzły myszką.
          </p>
        </div>

        {/* Generowanie własnego tematu AI */}
        <form onSubmit={handleGenerateCustomTopic} className="flex items-center space-x-2 w-full lg:w-auto">
          <input
            type="text"
            value={customTopicInput}
            onChange={(e) => setCustomTopicInput(e.target.value)}
            placeholder="Wpisz dowolny temat do wygenerowania grafu..."
            className="flex-1 lg:w-72 bg-slate-950 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
          />
          <button
            type="submit"
            disabled={!customTopicInput.trim() || isGenerating}
            className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium flex items-center space-x-1.5 disabled:opacity-40 shadow-md shadow-purple-600/20 transition-all whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isGenerating ? 'Generuję...' : 'Generuj Graf AI'}</span>
          </button>
        </form>
      </div>

      {/* Wybór predefiniowanych tematów & Legenda */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center space-x-2">
          <span className="text-slate-400 font-medium">Tematy akademickie:</span>
          {Object.keys(PREDEFINED_GRAPHS).map((key) => (
            <button
              key={key}
              onClick={() => handleSelectPreset(key)}
              className={`px-3 py-1.5 rounded-lg border font-medium transition-all ${
                selectedTopicKey === key && graphData.topic === PREDEFINED_GRAPHS[key].topic
                  ? 'bg-purple-600/20 text-purple-300 border-purple-500/40 shadow-sm'
                  : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              {PREDEFINED_GRAPHS[key].topic}
            </button>
          ))}
        </div>

        {/* Legenda kategorii */}
        <div className="flex items-center space-x-3 text-[11px] text-slate-400">
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
            <span>Rdzeń</span>
          </div>
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
            <span>Koncepcja</span>
          </div>
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-500" />
            <span>Zastosowanie</span>
          </div>
          <div className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <span>Wymóg wstępny</span>
          </div>
        </div>
      </div>

      {/* Płótno Canvas */}
      <div className="relative bg-slate-950 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl h-[540px]">
        {/* Kontrolki Zoomu */}
        <div className="absolute top-4 right-4 z-10 flex flex-col space-y-1.5 bg-slate-900/80 p-1.5 rounded-xl border border-slate-800 backdrop-blur-sm">
          <button
            onClick={() => setScale((s) => Math.min(2.0, s + 0.15))}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Przybliż"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => setScale((s) => Math.max(0.5, s - 0.15))}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Oddal"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setScale(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Zresetuj widok"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Informacja o temacie na Canvasie */}
        <div className="absolute bottom-4 left-4 z-10 bg-slate-900/80 px-3.5 py-2 rounded-xl border border-slate-800 backdrop-blur-sm text-xs">
          <p className="text-slate-400 text-[11px]">Bieżący temat ontologii:</p>
          <p className="text-white font-semibold">{graphData.topic}</p>
        </div>

        <canvas
          ref={canvasRef}
          width={1000}
          height={540}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          className="w-full h-full cursor-grab active:cursor-grabbing block"
        />
      </div>

      {/* Modal szczegółów pojęcia */}
      <NodeDetailModal
        node={selectedNode}
        onClose={() => setSelectedNode(null)}
        isMastered={selectedNode ? masteredNodeIds.includes(selectedNode.id) : false}
        onMasterConcept={(_nodeId) => {
          onIncrementConcepts();
          onIncrementXP(50);
        }}
      />
    </div>
  );
};
