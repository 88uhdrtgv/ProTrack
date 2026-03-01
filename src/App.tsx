/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Plus, 
  Download, 
  RotateCcw, 
  CheckCircle2, 
  AlertCircle, 
  Clock,
  Trash2,
  FileSpreadsheet
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Utility for cleaner tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Types ---

interface TransferHistory {
  timestamp: string;
  quantity: number;
  type: 'transfer' | 'reject';
}

interface StageData {
  transferred: number; // Total amount moved to next stage
  rejected: number;    // Total amount scrapped at this stage
  input: string;       // Current value in the input field for this stage
  history: TransferHistory[];
}

interface ProductionRow {
  id: string;
  date: string;
  partCode: string;
  received: number;
  paint: StageData;
  laser: StageData;
  cqa: StageData;
  done: number;
}

// --- Constants ---

const STORAGE_KEY = 'protrack_data_v1';

export default function App() {
  // --- State ---
  const [rows, setRows] = useState<ProductionRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [newRow, setNewRow] = useState({
    date: new Date().toISOString().split('T')[0],
    partCode: '',
    received: ''
  });

  // --- Initialization ---
  const fetchRows = async () => {
    try {
      const response = await fetch('/api/rows');
      if (response.ok) {
        const data = await response.json();
        setRows(data);
      }
    } catch (e) {
      console.error('Failed to load data', e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchRows();
    
    // Poll for changes every 5 seconds to keep all users in sync
    const interval = setInterval(fetchRows, 5000);
    return () => clearInterval(interval);
  }, []);

  // --- Handlers ---

  const handleAddRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRow.partCode || !newRow.received) return;

    const row: ProductionRow = {
      id: crypto.randomUUID(),
      date: newRow.date,
      partCode: newRow.partCode,
      received: parseInt(newRow.received) || 0,
      paint: { transferred: 0, rejected: 0, input: '', history: [] },
      laser: { transferred: 0, rejected: 0, input: '', history: [] },
      cqa: { transferred: 0, rejected: 0, input: '', history: [] },
      done: 0
    };

    try {
      const response = await fetch('/api/rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(row)
      });
      if (response.ok) {
        setRows([row, ...rows]);
        setNewRow({
          date: new Date().toISOString().split('T')[0],
          partCode: '',
          received: ''
        });
      }
    } catch (e) {
      console.error('Failed to add row', e);
    }
  };

  const handleDeleteRow = async (id: string) => {
    if (!confirm('Are you sure you want to delete this entry?')) return;
    
    try {
      const response = await fetch(`/api/rows/${id}`, { method: 'DELETE' });
      if (response.ok) {
        setRows(rows.filter(r => r.id !== id));
      }
    } catch (e) {
      console.error('Failed to delete row', e);
    }
  };

  const handleReset = async () => {
    if (!confirm('This will clear ALL data for ALL users. Are you sure?')) return;
    
    try {
      const response = await fetch('/api/reset', { method: 'POST' });
      if (response.ok) {
        setRows([]);
      }
    } catch (e) {
      console.error('Failed to reset data', e);
    }
  };

  const handleTransfer = async (rowId: string, stage: 'paint' | 'laser' | 'cqa') => {
    const row = rows.find(r => r.id === rowId);
    if (!row) return;

    const stageData = row[stage] as StageData;
    const amount = parseInt(stageData.input) || 0;
    
    // Validation: Calculate available amount
    let available = 0;
    if (stage === 'paint') available = row.received - stageData.transferred - stageData.rejected;
    if (stage === 'laser') available = row.paint.transferred - stageData.transferred - stageData.rejected;
    if (stage === 'cqa') available = row.laser.transferred - stageData.transferred - stageData.rejected;

    if (amount <= 0) return;
    if (amount > available) {
      alert(`Cannot transfer more than available (${available})`);
      return;
    }

    const newTransferred = stageData.transferred + amount;
    const remainingAfterTransfer = available - amount;
    
    let newRejected = stageData.rejected;
    const newHistory = [...stageData.history];
    
    // Record the transfer
    newHistory.push({
      timestamp: new Date().toLocaleString(),
      quantity: amount,
      type: 'transfer'
    });

    if (remainingAfterTransfer > 0) {
      const rejectInput = window.prompt(`You transferred ${amount}. There are ${remainingAfterTransfer} pieces remaining. \n\nHow many of these remaining pieces are REJECTED? \n(Enter 0 or leave blank if they are still PENDING)`, "0");
      
      if (rejectInput !== null) {
        const rejectQty = Math.min(parseInt(rejectInput) || 0, remainingAfterTransfer);
        if (rejectQty > 0) {
          newRejected += rejectQty;
          newHistory.push({
            timestamp: new Date().toLocaleString(),
            quantity: rejectQty,
            type: 'reject'
          });
        }
      }
    }
    
    const updatedStage = {
      transferred: newTransferred,
      rejected: newRejected,
      input: '',
      history: newHistory
    };

    const updatedRowData = {
      ...row,
      [stage]: updatedStage,
      done: stage === 'cqa' ? newTransferred : row.done
    };

    try {
      const response = await fetch(`/api/rows/${rowId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedRowData)
      });
      if (response.ok) {
        setRows(prevRows => prevRows.map(r => r.id === rowId ? updatedRowData : r));
      }
    } catch (e) {
      console.error('Failed to update row', e);
    }
  };

  const handleInputChange = (rowId: string, stage: 'paint' | 'laser' | 'cqa', value: string) => {
    setRows(prevRows => prevRows.map(row => {
      if (row.id !== rowId) return row;
      return {
        ...row,
        [stage]: { ...row[stage], input: value }
      };
    }));
  };

  const handleReject = async (rowId: string, stage: 'paint' | 'laser' | 'cqa') => {
    const row = rows.find(r => r.id === rowId);
    if (!row) return;

    const stageData = row[stage] as StageData;
    let available = 0;
    if (stage === 'paint') available = row.received;
    if (stage === 'laser') available = row.paint.transferred;
    if (stage === 'cqa') available = row.laser.transferred;

    const pending = available - stageData.transferred - stageData.rejected;
    if (pending <= 0) return;

    if (!confirm(`Reject all ${pending} pending pieces in ${stage.toUpperCase()}?`)) return;

    const updatedStage = { 
      ...stageData, 
      rejected: stageData.rejected + pending,
      history: [...stageData.history, {
        timestamp: new Date().toLocaleString(),
        quantity: pending,
        type: 'reject'
      }]
    };

    const updatedRowData = {
      ...row,
      [stage]: updatedStage
    };

    try {
      const response = await fetch(`/api/rows/${rowId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedRowData)
      });
      if (response.ok) {
        setRows(prevRows => prevRows.map(r => r.id === rowId ? updatedRowData : r));
      }
    } catch (e) {
      console.error('Failed to update row', e);
    }
  };

  const exportToExcel = () => {
    const exportData = rows.map(row => ({
      Date: row.date,
      'Part Code': row.partCode,
      Receive: row.received,
      'Paint (Transferred)': row.paint.transferred,
      'Paint (Rejected)': row.paint.rejected,
      'Paint (Pending)': row.received - row.paint.transferred - row.paint.rejected,
      'Laser (Transferred)': row.laser.transferred,
      'Laser (Rejected)': row.laser.rejected,
      'Laser (Pending)': row.paint.transferred - row.laser.transferred - row.laser.rejected,
      'CQA (Transferred)': row.cqa.transferred,
      'CQA (Rejected)': row.cqa.rejected,
      'CQA (Pending)': row.laser.transferred - row.cqa.transferred - row.cqa.rejected,
      Done: row.done
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Production Data");
    XLSX.writeFile(wb, `Production_Tracking_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // --- Calculations ---

  const totals = useMemo(() => {
    return rows.reduce((acc, row) => {
      acc.received += row.received;
      acc.paintPending += (row.received - row.paint.transferred - row.paint.rejected);
      acc.paintRejected += row.paint.rejected;
      acc.laserPending += (row.paint.transferred - row.laser.transferred - row.laser.rejected);
      acc.laserRejected += row.laser.rejected;
      acc.cqaPending += (row.laser.transferred - row.cqa.transferred - row.cqa.rejected);
      acc.cqaRejected += row.cqa.rejected;
      acc.done += row.done;
      return acc;
    }, { 
      received: 0, 
      paintPending: 0, paintRejected: 0,
      laserPending: 0, laserRejected: 0,
      cqaPending: 0, cqaRejected: 0,
      done: 0 
    });
  }, [rows]);

  // --- Render Helpers ---

  const renderStageCell = (row: ProductionRow, stage: 'paint' | 'laser' | 'cqa') => {
    let available = 0;
    if (stage === 'paint') available = row.received;
    if (stage === 'laser') available = row.paint.transferred;
    if (stage === 'cqa') available = row.laser.transferred;

    const transferred = row[stage].transferred;
    const rejected = row[stage].rejected;
    const pending = available - transferred - rejected;
    
    const isError = pending < 0;
    const isCompleted = pending === 0 && available > 0;

    return (
      <td className="p-2 border border-slate-200 align-top min-w-[170px]">
        <div className="flex flex-col gap-1 text-[10px]">
          <div className="flex justify-between items-center border-b border-slate-100 pb-1 mb-1">
            <span className="text-slate-500 font-semibold uppercase">Avail:</span>
            <span className="font-mono font-bold text-slate-700">{available}</span>
          </div>
          
          <div className={cn(
            "flex justify-between items-center px-1.5 py-0.5 rounded",
            pending > 0 ? "bg-amber-50 text-amber-700" : "bg-slate-50 text-slate-400"
          )}>
            <span>Pending:</span>
            <span className="font-mono font-bold">{pending}</span>
          </div>

          <div className={cn(
            "flex justify-between items-center px-1.5 py-0.5 rounded",
            rejected > 0 ? "bg-red-50 text-red-600" : "bg-slate-50 text-slate-400"
          )}>
            <span>Rejected:</span>
            <span className="font-mono font-bold">{rejected}</span>
          </div>

          <div className="flex justify-between items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
            <span>Transferred:</span>
            <span className="font-mono font-bold">{transferred}</span>
          </div>
          
          <div className="mt-2 flex flex-col gap-1">
            <div className="flex gap-1">
              <input 
                type="number"
                value={row[stage].input}
                onChange={(e) => handleInputChange(row.id, stage, e.target.value)}
                placeholder="Qty"
                className="w-full px-2 py-1 border border-slate-300 rounded focus:ring-1 focus:ring-indigo-500 outline-none text-xs"
              />
              <button 
                onClick={() => handleTransfer(row.id, stage)}
                className="px-2 py-1 bg-indigo-600 text-white rounded hover:bg-indigo-700 transition-colors font-bold whitespace-nowrap"
              >
                OK
              </button>
            </div>
            {pending > 0 && (
              <button 
                onClick={() => handleReject(row.id, stage)}
                className="w-full py-1 text-[9px] border border-red-200 text-red-500 rounded hover:bg-red-50 transition-colors uppercase font-bold"
              >
                Reject All Pending
              </button>
            )}
          </div>

          {/* History Log */}
          {row[stage].history.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100 max-h-[60px] overflow-y-auto scrollbar-thin">
              <div className="text-[8px] font-bold text-slate-400 uppercase mb-1">History:</div>
              {row[stage].history.map((h, idx) => (
                <div key={idx} className="flex justify-between items-center text-[8px] leading-tight mb-0.5">
                  <span className={cn(
                    "font-medium",
                    h.type === 'transfer' ? "text-emerald-600" : "text-red-500"
                  )}>
                    {h.type === 'transfer' ? '→' : '✕'} {h.quantity}
                  </span>
                  <span className="text-slate-400 text-[7px]">
                    {h.timestamp.split(', ')[0].split('/').slice(0,2).join('/')} {h.timestamp.split(', ')[1]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </td>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
              <FileSpreadsheet className="text-indigo-600" />
              ProTrack Excel
            </h1>
            <p className="text-slate-500">Production Workflow Tracking System</p>
          </div>
          
          <div className="flex items-center gap-2">
            <button 
              onClick={exportToExcel}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg shadow-sm hover:bg-slate-50 transition-all text-sm font-medium"
            >
              <Download size={16} />
              Export Excel
            </button>
            <button 
              onClick={handleReset}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg shadow-sm hover:text-red-600 hover:border-red-200 transition-all text-sm font-medium"
            >
              <RotateCcw size={16} />
              Reset
            </button>
          </div>
        </header>

        {/* New Entry Form */}
        <section className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400 mb-4 flex items-center gap-2">
            <Plus size={14} />
            New Production Entry
          </h2>
          <form onSubmit={handleAddRow} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Date</label>
              <input 
                type="date" 
                value={newRow.date}
                onChange={e => setNewRow({...newRow, date: e.target.value})}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Part Code</label>
              <input 
                type="text" 
                placeholder="e.g. PC-102"
                value={newRow.partCode}
                onChange={e => setNewRow({...newRow, partCode: e.target.value})}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Receive Qty</label>
              <input 
                type="number" 
                placeholder="0"
                value={newRow.received}
                onChange={e => setNewRow({...newRow, received: e.target.value})}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <button 
              type="submit"
              className="w-full px-4 py-2 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 transition-all flex items-center justify-center gap-2"
            >
              <Plus size={18} />
              Add Entry
            </button>
          </form>
        </section>

        {/* Main Table */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="p-3 text-left font-semibold text-slate-600 border-r border-slate-200">Date</th>
                  <th className="p-3 text-left font-semibold text-slate-600 border-r border-slate-200">Part Code</th>
                  <th className="p-3 text-center font-semibold text-slate-600 border-r border-slate-200 bg-blue-50/30">Receive</th>
                  <th className="p-3 text-center font-semibold text-slate-600 border-r border-slate-200">Paint</th>
                  <th className="p-3 text-center font-semibold text-slate-600 border-r border-slate-200">Laser</th>
                  <th className="p-3 text-center font-semibold text-slate-600 border-r border-slate-200">CQA</th>
                  <th className="p-3 text-center font-semibold text-slate-600 border-r border-slate-200 bg-emerald-50/30">Done</th>
                  <th className="p-3 text-center font-semibold text-slate-600 border-r border-slate-200 bg-red-50/30">Total Loss</th>
                  <th className="p-3 text-center font-semibold text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={9} className="p-12 text-center text-slate-400 italic">
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                        Loading production data...
                      </div>
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-12 text-center text-slate-400 italic">
                      No production data recorded yet. Add an entry above to get started.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const totalRejected = row.paint.rejected + row.laser.rejected + row.cqa.rejected;
                    const totalPending = (row.received - row.done - totalRejected);
                    
                    return (
                      <tr key={row.id} className="border-b border-slate-100 hover:bg-slate-50/50 transition-colors">
                        <td className="p-3 border-r border-slate-100 whitespace-nowrap font-mono text-xs">{row.date}</td>
                        <td className="p-3 border-r border-slate-100 font-medium">{row.partCode}</td>
                        <td className="p-3 border-r border-slate-100 text-center font-bold bg-blue-50/10">{row.received}</td>
                        
                        {renderStageCell(row, 'paint')}
                        {renderStageCell(row, 'laser')}
                        {renderStageCell(row, 'cqa')}

                        <td className="p-3 border-r border-slate-100 text-center bg-emerald-50/10">
                          <div className="flex flex-col items-center gap-1">
                            <span className="text-xl font-bold text-emerald-600">{row.done}</span>
                            {row.done === row.received && row.received > 0 && (
                              <CheckCircle2 size={14} className="text-emerald-500" />
                            )}
                          </div>
                        </td>
                        <td className="p-3 border-r border-slate-100 text-center bg-red-50/10">
                          <div className="flex flex-col items-center">
                            <span className={cn(
                              "text-lg font-bold",
                              totalRejected > 0 ? "text-red-600" : "text-slate-400"
                            )}>
                              {totalRejected}
                            </span>
                            {totalPending > 0 && (
                              <span className="text-[9px] text-amber-600 font-bold uppercase">
                                {totalPending} Pending
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          <button 
                            onClick={() => handleDeleteRow(row.id)}
                            className="p-2 text-slate-300 hover:text-red-500 transition-colors"
                            title="Delete Row"
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot className="bg-slate-900 text-white">
                  <tr>
                    <td colSpan={2} className="p-4 font-bold text-right uppercase tracking-wider text-xs text-slate-400">Total Summary</td>
                    <td className="p-4 text-center font-mono font-bold text-lg border-r border-slate-700">{totals.received}</td>
                    <td className="p-4 text-center border-r border-slate-700">
                      <div className="flex flex-col">
                        <span className="text-[9px] text-slate-400 uppercase">Paint</span>
                        <div className="flex justify-center gap-2">
                          <span className="font-mono font-bold text-amber-400" title="Pending">{totals.paintPending}P</span>
                          <span className="font-mono font-bold text-red-400" title="Rejected">{totals.paintRejected}R</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-4 text-center border-r border-slate-700">
                      <div className="flex flex-col">
                        <span className="text-[9px] text-slate-400 uppercase">Laser</span>
                        <div className="flex justify-center gap-2">
                          <span className="font-mono font-bold text-amber-400" title="Pending">{totals.laserPending}P</span>
                          <span className="font-mono font-bold text-red-400" title="Rejected">{totals.laserRejected}R</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-4 text-center border-r border-slate-700">
                      <div className="flex flex-col">
                        <span className="text-[9px] text-slate-400 uppercase">CQA</span>
                        <div className="flex justify-center gap-2">
                          <span className="font-mono font-bold text-amber-400" title="Pending">{totals.cqaPending}P</span>
                          <span className="font-mono font-bold text-red-400" title="Rejected">{totals.cqaRejected}R</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-4 text-center bg-emerald-900/50">
                      <div className="flex flex-col">
                        <span className="text-[10px] text-emerald-400 uppercase">Completed</span>
                        <span className="font-mono font-bold text-xl text-emerald-400">{totals.done}</span>
                      </div>
                    </td>
                    <td className="p-4 text-center bg-red-900/50 border-r border-slate-700">
                      <div className="flex flex-col">
                        <span className="text-[10px] text-red-400 uppercase">Total Loss</span>
                        <div className="flex flex-col items-center">
                          <span className="font-mono font-bold text-lg text-red-400">
                            {totals.paintRejected + totals.laserRejected + totals.cqaRejected}
                          </span>
                          <span className="text-[9px] text-amber-400 font-bold">
                            {totals.paintPending + totals.laserPending + totals.cqaPending} PENDING
                          </span>
                        </div>
                      </div>
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-6 p-4 bg-white rounded-lg border border-slate-200 shadow-sm text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-emerald-500"></div>
            <span>Completed / No Rejection</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-amber-500"></div>
            <span>Pending Pieces (In Progress)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-red-500"></div>
            <span>Rejected Pieces (Scrapped)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-red-500"></div>
            <span>Error / Over-transfer</span>
          </div>
          <div className="ml-auto flex items-center gap-2 italic">
            <Clock size={12} />
            Auto-saved to local storage
          </div>
        </div>

      </div>
    </div>
  );
}
