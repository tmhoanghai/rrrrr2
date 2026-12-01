import { describe, it, expect, beforeEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractFileOperationsFromMarkdown,
  extractFilesFromMarkdown,
  stripFileOperationMarkers,
} from '../src/lib/fileGenerator';
import {
  evaluateSpreadsheetGrid,
  exportGridToCsv,
  exportGridToMarkdown,
  parseSpreadsheetInput,
} from '../src/lib/spreadsheetEngine';
import {
  applyWorkspaceFileChanges,
  computeLineDiff,
  mergeOperationsForChat,
  resolveWorkspaceFilePath,
  verifyWorkspaceExecution,
} from '../src/lib/workspaceOps';
import {
  WORKSPACE_TEMPLATES,
  buildWorkspaceProject,
  detectWorkspaceLanguages,
  runWorkspaceBuildCheck,
} from '../src/lib/workspaceBuilder';
import {
  buildPythonStdinPreamble,
  runCppProject,
  runJavaProject,
} from '../src/lib/polyglotRunner';
import {
  deleteVaultFolder,
  getAccountVaultKey,
  getRememberedGoogleAccounts,
  listVaultFolders,
  rememberGoogleAccount,
  renameVaultFolder,
  saveVaultFolder,
} from '../src/lib/folderVault';
import { classifyImplicitVisualIntent, getSystemPrompt } from '../src/lib/neuralBridge';
import { AIMode, Language, WorkspaceFile } from '../src/types';

const mk = (filePath: string, content: string): WorkspaceFile => ({
  path: filePath,
  name: filePath.split('/').pop() || filePath,
  mimeType: 'text/plain',
  size: content.length,
  content,
  isBinary: false,
});

const memStore = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => memStore.get(k) ?? null,
  setItem: (k: string, v: string) => { memStore.set(k, v); },
  removeItem: (k: string) => { memStore.delete(k); },
  clear: () => { memStore.clear(); },
};

describe('File Workflow Tracking & Interactive Spreadsheet Engine', () => {
  it('extracts create, edit, delete, and live streaming file operations cleanly', () => {
    const existing = ['src/App.tsx', 'src/oldHelper.ts'];
    const md = [
      'Đang tiến hành sửa lỗi dự án:',
      'FILENAME: src/App.tsx\n```tsx\nexport default function App() { return null; }\n```',
      'FILENAME: src/newUtil.ts\n```ts\nexport const x = 1;\n```',
      'DELETE_FILE: src/oldHelper.ts',
      'FILENAME: src/streamingFile.ts\n```ts\nexport const pending = true;',
    ].join('\n');

    expect(extractFileOperationsFromMarkdown(md, existing, true)).toEqual([
      { path: 'src/oldHelper.ts', action: 'delete', status: 'done' },
      { path: 'src/App.tsx', action: 'edit', status: 'done' },
      { path: 'src/newUtil.ts', action: 'create', status: 'done' },
      { path: 'src/streamingFile.ts', action: 'create', status: 'running' },
    ]);
    expect(stripFileOperationMarkers(md)).not.toContain('DELETE_FILE:');

    const withSheet = '```spreadsheet\n{"title":"T","columns":["A"],"rows":[["1"]]}\n```';
    expect(extractFilesFromMarkdown(withSheet).length).toBe(0);
    expect(extractFileOperationsFromMarkdown(withSheet, [], false).length).toBe(0);
  });

  it('evaluates spreadsheet formulas safely including ranges, IF, ROUND, and cycle/div0 detection', () => {
    const grid = parseSpreadsheetInput(
      JSON.stringify({
        title: 'Doanh thu',
        columns: ['Mục', 'SL', 'Đơn giá', 'Thành tiền', 'Đánh giá'],
        rows: [
          ['SP A', '2', '100', '=B1*C1', '=IF(D1>=200,"Đạt","Thấp")'],
          ['SP B', '3', '150', '=B2*C2', '=IF(D2>=200,"Đạt","Thấp")'],
          ['Tổng', '=SUM(B1:B2)', '=ROUND(AVERAGE(C1:C2),1)', '=SUM(D1:D2)', ''],
        ],
      })
    );

    const evaluated = evaluateSpreadsheetGrid(grid.rows);
    expect(evaluated[0][3].value).toBe(200);
    expect(evaluated[0][4].value).toBe('Đạt');
    expect(evaluated[1][3].value).toBe(450);
    expect(evaluated[2][1].value).toBe(5);
    expect(evaluated[2][2].value).toBe(125);
    expect(evaluated[2][3].value).toBe(650);

    expect(exportGridToCsv(grid.columns, evaluated)).toContain('Tổng,5,125,650,');
    expect(exportGridToMarkdown(grid.columns, evaluated)).toContain('| Tổng | 5 | 125 | 650 |');

    const evalErr = evaluateSpreadsheetGrid([['=B1+1', '=A1+1', '=10/0']]);
    expect(evalErr[0][0].error).toBe('#CYCLE!');
    expect(evalErr[0][1].error).toBe('#CYCLE!');
    expect(evalErr[0][2].error).toBe('#DIV/0!');
  });

  it('parses Markdown tables into spreadsheet grids and documents DELETE_FILE & spreadsheet in system prompt', () => {
    const grid = parseSpreadsheetInput('| Tên | Điểm |\n| --- | --- |\n| An | 8 |\n| Bình | 9 |\n| TB | =AVERAGE(B1:B2) |');
    expect(grid.columns).toEqual(['Tên', 'Điểm']);
    expect(evaluateSpreadsheetGrid(grid.rows)[2][1].value).toBe(8.5);

    const prompt = getSystemPrompt(AIMode.CODE, Language.VIETNAMESE, '', '', false, 1);
    expect(prompt).toContain('DELETE_FILE:');
    expect(prompt).toContain('```spreadsheet');
  });
});

describe('Line Diff, Workspace Path Resolution & Build Checks', () => {
  it('computes accurate line additions, deletions, and resolves unambiguous paths safely', () => {
    const oldText = ['line 1', 'line 2', 'const a = 1;', 'line 4', 'line 5'].join('\n');
    const newText = ['line 1', 'line 2', 'const a = 2;', 'const b = 3;', 'line 4', 'line 5'].join('\n');

    const diff = computeLineDiff(oldText, newText, 1);
    expect(diff).toMatchObject({ hasChanges: true, added: 2, removed: 1 });
    expect(diff.lines.some((l) => l.type === 'remove' && l.text === 'const a = 1;')).toBe(true);
    expect(diff.lines.some((l) => l.type === 'add' && l.text === 'const b = 3;')).toBe(true);
    expect(computeLineDiff(oldText, oldText)).toEqual({ lines: [], added: 0, removed: 0, hasChanges: false });

    const files = [
      mk('src/App.tsx', 'export default function App() { return null; }'),
      mk('src/utils/index.ts', 'export const util = 1;'),
      mk('src/components/index.ts', 'export const comp = 2;'),
    ];
    expect(resolveWorkspaceFilePath(files, 'App.tsx')).toBe('src/App.tsx');
    expect(resolveWorkspaceFilePath(files, './src/App.tsx')).toBe('src/App.tsx');
    expect(resolveWorkspaceFilePath(files, 'index.ts')).toBe('index.ts');
    expect(resolveWorkspaceFilePath(files, 'components/index.ts')).toBe('src/components/index.ts');
  });

  it('snapshots pre-edit oldContent, newContent, line deltas, and deletions accurately', () => {
    const initial: WorkspaceFile[] = [
      mk('src/App.tsx', 'import React from "react";\nexport default function App() {\n  return <div>Old</div>;\n}'),
      mk('src/legacy.ts', 'export const oldFlag = true;'),
    ];
    const changeSet = applyWorkspaceFileChanges(
      initial,
      [
        { path: 'App.tsx', content: 'import React from "react";\nexport default function App() {\n  return <div>New</div>;\n  // ok\n}' },
        { path: 'src/helper.ts', content: 'export const sum = (a: number, b: number) => a + b;' },
      ],
      ['src/legacy.ts']
    );

    expect(changeSet.updatedPaths).toEqual(['src/App.tsx', 'src/helper.ts']);
    expect(changeSet.nextFiles.some((f) => f.path === 'src/legacy.ts')).toBe(false);
    expect(changeSet.operations.find((o) => o.path === 'src/App.tsx')).toMatchObject({ action: 'edit' });
    expect(changeSet.operations.find((o) => o.path === 'src/helper.ts')).toMatchObject({ action: 'create', addedLines: 1 });
    expect(changeSet.operations.find((o) => o.path === 'src/legacy.ts')).toMatchObject({ action: 'delete', removedLines: 1 });

    const md = 'FILENAME: src/App.tsx\n```tsx\nexport default function App() { return null; }\n```';
    const merged = mergeOperationsForChat(changeSet.operations, extractFileOperationsFromMarkdown(md, ['src/App.tsx'], false), extractFilesFromMarkdown(md));
    expect(merged.filter((m) => m.path === 'src/App.tsx')).toHaveLength(1);
    expect(merged.find((m) => m.path === 'src/App.tsx')?.oldContent).toContain('Old');
  });

  it('flags missing imports / symbols / bare hooks and passes valid modular React workspaces', () => {
    const broken = runWorkspaceBuildCheck([
      mk('src/utils/math.ts', 'export const add = (a: number, b: number) => a + b;'),
      mk('src/App.tsx', "import { add, nonExistentSymbol } from './utils/math';\nimport missingThing from '@/components/Missing';\nexport function App() {\n  const [count, setCount] = useState(0);\n  return <button onClick={() => setCount(add(count, 1))}>{count}</button>;\n}"),
    ]);
    expect(broken.ok).toBe(false);
    expect(broken.errors.some((e) => e.includes('nonExistentSymbol'))).toBe(true);
    expect(broken.errors.some((e) => e.includes('@/components/Missing'))).toBe(true);
    expect(broken.errors.some((e) => e.includes('useState()'))).toBe(true);
    expect(broken.errors.some((e) => e.includes('export default'))).toBe(true);

    const valid = runWorkspaceBuildCheck([
      mk('index.html', '<!DOCTYPE html><html><body><div id="root"></div></body></html>'),
      mk('src/utils/math.ts', 'export const add = (a: number, b: number) => a + b;'),
      mk('src/App.tsx', "import React, { useState } from 'react';\nimport { add } from '@/utils/math';\nexport default function App() {\n  const [count, setCount] = useState(0);\n  return <div><button onClick={() => setCount(add(count, 1))}>{count}</button></div>;\n}"),
    ]);
    expect(valid.errors).toEqual([]);
    expect(valid.ok).toBe(true);
  });

  it('routes implicit visual & spreadsheet intents and preserves minimal UI', () => {
    expect(classifyImplicitVisualIntent('Khảo sát và tìm cực trị hàm số y = x^2 - 4x + 3')).toMatchObject({ preferChart: true, suppressVisuals: false });
    expect(classifyImplicitVisualIntent('So sánh doanh thu giữa quý 1 và quý 2').preferChart).toBe(true);
    expect(classifyImplicitVisualIntent('Lập dự toán chi tiêu hàng tháng gồm tiền nhà, ăn uống, tiết kiệm')).toMatchObject({ preferSpreadsheet: true, suppressVisuals: false });
    expect(classifyImplicitVisualIntent('Fix lỗi TypeError trong file src/App.tsx giúp mình')).toMatchObject({ suppressVisuals: true, preferChart: false });
    expect(classifyImplicitVisualIntent('Thủ đô của Nhật Bản là gì?')).toMatchObject({ suppressVisuals: true, preferChart: false, preferSpreadsheet: false });

    const appSource = fs.readFileSync(path.resolve(__dirname, '../src/App.tsx'), 'utf-8');
    const mdSource = fs.readFileSync(path.resolve(__dirname, '../src/components/MarkdownRenderer.tsx'), 'utf-8');
    expect(appSource).not.toContain('isSpreadsheetLabOpen');
    expect(appSource).not.toContain('<span>Bảng tính</span>');
    expect(mdSource).not.toContain('Mở Bảng tính');
    expect(mdSource).toContain('SpreadsheetTableBlock');
  });
});

describe('Polyglot Runner (Java, C/C++, Python) & Folder Vault', () => {
  beforeEach(() => {
    memStore.clear();
  });

  it('executes single-file and multi-file Java OOP projects and reports brace errors', () => {
    const res1 = runJavaProject([
      mk('Main.java', `public class Main {\n  public static void main(String[] args) {\n    double avg = 9.75;\n    int whole = (int) avg;\n    double ratio = (double) whole / 2;\n    int sum = 0;\n    for (int i = 1; i <= 4; i++) sum += i;\n    System.out.printf("whole=%d ratio=%.1f sum=%d%n", whole, ratio, sum);\n  }\n}`),
    ]);
    expect(res1).toMatchObject({ ok: true, exitCode: 0, stdout: 'whole=9 ratio=4.5 sum=10' });

    const res2 = runJavaProject(
      [
        mk('src/Student.java', `public class Student {\n  private String name;\n  private int score;\n  public Student(String name, int score) { this.name = name; this.score = score; }\n  public String label() { return this.name + ":" + this.score; }\n}`),
        mk('src/Main.java', `import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    int bonus = sc.nextInt();\n    ArrayList<Student> list = new ArrayList<>();\n    list.add(new Student("An", 8 + bonus));\n    list.add(new Student("Binh", 7 + bonus));\n    for (Student s : list) System.out.println(s.label());\n    System.out.println("count=" + list.size());\n  }\n}`),
      ],
      'src/Main.java',
      '2'
    );
    expect(res2.stdout).toBe('An:10\nBinh:9\ncount=2');

    const res3 = runJavaProject([mk('Broken.java', 'public class Broken { public static void main(String[] args) { System.out.println("hi"); }')]);
    expect(res3.ok).toBe(false);
    expect(res3.stderr).toContain('Broken.java');
  });

  it('executes C/C++ via JSCPP/fallback STL VM and executes Python 3 stdin preamble', () => {
    const resCpp = runCppProject(
      [mk('main.cpp', `#include <iostream>\nusing namespace std;\nint main() { int a, b; cin >> a >> b; cout << "Sum=" << (a + b) << endl; return 0; }`)],
      'main.cpp',
      '5 7'
    );
    expect(resCpp).toMatchObject({ ok: true, engine: 'JSCPP', stdout: 'Sum=12' });

    const resMulti = runCppProject([
      mk('include/math_utils.h', `#pragma once\nint square(int x);`),
      mk('src/math_utils.cpp', `#include "include/math_utils.h"\nint square(int x) { return x * x; }`),
      mk('src/main.cpp', `#include <iostream>\n#include "include/math_utils.h"\nusing namespace std;\nint main() { cout << "sq=" << square(6) << endl; return 0; }`),
    ], 'src/main.cpp');
    expect(resMulti.stdout).toBe('sq=36');

    const resStl = runCppProject([
      mk('algo.cpp', `#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\nint main() { vector<int> nums = {9, 2, 5, 1}; nums.push_back(4); sort(nums.begin(), nums.end()); int total = 0; for (auto x : nums) total += x; cout << "size=" << nums.size() << " first=" << nums.front() << " sum=" << total << endl; return 0; }`),
    ], 'algo.cpp');
    expect(resStl.stdout).toBe('size=5 first=1 sum=21');

    const badCpp = runCppProject([mk('bad.cpp', 'int main() { return 0;')]);
    expect(badCpp.ok).toBe(false);
    expect(badCpp.stderr).toContain('bad.cpp');

    const pyOut = execFileSync('python3', ['-c', `${buildPythonStdinPreamble('Minh\n10\n15')}\nname = input("Name: ")\na = int(input())\nb = int(input())\nprint(f"{name}:{a+b}")`], { encoding: 'utf8' });
    expect(pyOut.trim()).toBe('Name: Minh:25');
  });

  it('validates all workspace templates and isolates saved folders per Google account', async () => {
    const langs = detectWorkspaceLanguages([mk('src/Main.java', 'class Main {}'), mk('src/main.cpp', 'int main(){}'), mk('app.py', 'print(1)'), mk('src/App.tsx', 'export default () => null;')]);
    expect(langs).toEqual(expect.arrayContaining(['Java', 'C/C++', 'Python', 'TypeScript']));

    expect(WORKSPACE_TEMPLATES.length).toBeGreaterThanOrEqual(7);
    for (const tpl of WORKSPACE_TEMPLATES) {
      const check = runWorkspaceBuildCheck(tpl.files, tpl.folderName);
      expect(check.ok, `Template ${tpl.id} failed: ${check.errors.join('; ')}`).toBe(true);
    }

    expect(runJavaProject(WORKSPACE_TEMPLATES.find(t => t.id === 'java-oop')!.files, undefined, '3').stdout).toContain('Average score: 9.10');
    expect(runCppProject(WORKSPACE_TEMPLATES.find(t => t.id === 'cpp-algo')!.files, undefined, '5').stdout.length).toBeGreaterThan(0);

    expect(getAccountVaultKey({ email: '  User@Gmail.com ' })).toBe('user@gmail.com');
    expect(getAccountVaultKey({ username: 'DevOne' })).toBe('devone');
    expect(getAccountVaultKey(null)).toBe('guest');

    const aliceKey = getAccountVaultKey({ email: 'alice@gmail.com', username: 'Alice' });
    const bobKey = getAccountVaultKey({ email: 'bob@gmail.com', username: 'Bob' });
    rememberGoogleAccount({ email: 'alice@gmail.com', username: 'Alice' });
    rememberGoogleAccount({ email: 'bob@gmail.com', username: 'Bob' });
    expect(getRememberedGoogleAccounts().map(a => a.email)).toEqual(['bob@gmail.com', 'alice@gmail.com']);

    const f1 = await saveVaultFolder(aliceKey, { name: 'java-homework', files: [mk('Main.java', 'public class Main {}')] });
    const f2 = await saveVaultFolder(aliceKey, { name: 'cpp-contest', files: [mk('main.cpp', 'int main(){return 0;}')] });
    const b1 = await saveVaultFolder(bobKey, { name: 'bob-python', files: [mk('main.py', 'print("bob")')] });

    expect(await listVaultFolders(aliceKey)).toHaveLength(2);
    expect(await listVaultFolders(bobKey)).toHaveLength(1);
    await deleteVaultFolder(bobKey, f1.id);
    expect(await listVaultFolders(aliceKey)).toHaveLength(2);
    expect((await renameVaultFolder(aliceKey, f1.id, 'java-oop-v2'))?.name).toBe('java-oop-v2');
    await deleteVaultFolder(aliceKey, f2.id);
    expect((await listVaultFolders(getAccountVaultKey({ email: 'ALICE@GMAIL.COM' })))[0].files[0].path).toBe('Main.java');
    expect(b1.accountKey).toBe('bob@gmail.com');
  });

  it('runs real verifyWorkspaceExecution, supports 500+ file workspaces, and handles Java OOP + Scanner.nextLine + Python priority', async () => {
    const pyBroken = await verifyWorkspaceExecution([
      mk('app.py', 'def broken()\n    print("oops")'),
    ]);
    expect(pyBroken.ok).toBe(false);
    expect(pyBroken.errors.length).toBeGreaterThan(0);

    const javaVerifyFail = await verifyWorkspaceExecution([
      mk('Main.java', 'public class Main { public static void main(String[] args) { missingVar.run(); } }'),
    ]);
    expect(javaVerifyFail.ok).toBe(false);
    expect(javaVerifyFail.stage).toBe('runtime');

    const pyWithStrayJs = buildWorkspaceProject([
      mk('main.py', 'print("py wins")'),
      mk('legacy_helper.js', 'function helper() { return 42; }'),
    ], 'py-proj');
    expect(pyWithStrayJs.mode).toBe('python');
    expect(pyWithStrayJs.pythonEntry?.path).toBe('main.py');

    const javaAdvanced = runJavaProject(
      [
        mk('model/Role.java', 'package model;\npublic enum Role { ADMIN, USER }\npublic record Tag(String key, int weight) {}\ninterface Printable { String show(); }'),
        mk('Main.java', `import java.util.*;
import model.Role;
public class Main {
  public static void main(String[] args) {
    Scanner sc = new Scanner(System.in);
    int age = sc.nextInt();
    sc.nextLine();
    String fullLine = sc.nextLine();
    Map<String, List<Integer>> groups = new HashMap<>();
    groups.put("nums", new ArrayList<>());
    groups.get("nums").add(age);
    String fmt = String.format("%s|%d|%s", fullLine, groups.get("nums").size(), Role.ADMIN);
    System.out.println(fmt);
  }
}`),
      ],
      'Main.java',
      '21\nNguyen Van A\n'
    );
    expect(javaAdvanced.ok).toBe(true);
    expect(javaAdvanced.stdout).toBe('Nguyen Van A|1|ADMIN');

    const largeFiles: WorkspaceFile[] = Array.from({ length: 560 }, (_, idx) =>
      mk(`modules/sub${idx % 10}/mod_${idx}.py`, `def fn_${idx}():\n    return ${idx}\n`)
    );
    const largeBuild = runWorkspaceBuildCheck(largeFiles, 'mega-py');
    expect(largeBuild.stats.codeFiles).toBe(560);
    expect(largeBuild.ok).toBe(true);

    const largeExplorer = buildWorkspaceProject(
      Array.from({ length: 560 }, (_, idx) => mk(`docs/file_${idx}.txt`, `Line ${idx}`)),
      'mega-explorer'
    );
    expect(largeExplorer.mode).toBe('explorer');
    expect(largeExplorer.html).toContain('docs/file_559.txt');
  });
});
