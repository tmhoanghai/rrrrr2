import React from 'react';
export type NukeStage = 'idle' | 'warning' | 'flash' | 'mushroom' | 'fallout' | 'missile' | 'explosion' | 'emp-blackout' | 'aftermath';
export const NuclearFallout: React.FC<{ stage?: NukeStage; center?: { x: number; y: number } }> = ({ stage = 'idle' }) => {
  if (stage === 'idle') return null;
  return <div className="fixed inset-0 pointer-events-none z-50 bg-amber-500/10 flex items-center justify-center font-mono text-amber-400">Nuclear Fallout Active ({stage})</div>;
};
export default NuclearFallout;
