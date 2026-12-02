declare module 'vscode' {
  export interface Disposable {
    dispose(): unknown;
  }

  export type Event<T> = (
    listener: (e: T) => unknown,
    thisArgs?: unknown,
    disposables?: Disposable[]
  ) => Disposable;

  export class Uri {
    readonly scheme: string;
    readonly authority: string;
    readonly path: string;
    readonly query: string;
    readonly fragment: string;
    readonly fsPath: string;
    with(change: {
      scheme?: string;
      authority?: string;
      path?: string;
      query?: string;
      fragment?: string;
    }): Uri;
    toString(skipEncoding?: boolean): string;
    static parse(value: string, strict?: boolean): Uri;
    static file(path: string): Uri;
    static joinPath(base: Uri, ...pathSegments: string[]): Uri;
  }

  export class Position {
    readonly line: number;
    readonly character: number;
    constructor(line: number, character: number);
  }

  export class Range {
    readonly start: Position;
    readonly end: Position;
    constructor(start: Position, end: Position);
    constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
  }

  export class Selection extends Range {
    readonly anchor: Position;
    readonly active: Position;
    constructor(anchor: Position, active: Position);
  }

  export class ThemeColor {
    readonly id: string;
    constructor(id: string);
  }

  export class MarkdownString {
    value: string;
    isTrusted?: boolean;
    supportThemeIcons?: boolean;
    constructor(value?: string, supportThemeIcons?: boolean);
    appendMarkdown(value: string): MarkdownString;
    appendText(value: string): MarkdownString;
  }

  export enum StatusBarAlignment {
    Left = 1,
    Right = 2,
  }

  export enum ColorThemeKind {
    Light = 1,
    Dark = 2,
    HighContrast = 3,
    HighContrastLight = 4,
  }

  export enum ViewColumn {
    Active = -1,
    Beside = -2,
    One = 1,
    Two = 2,
    Three = 3,
  }

  export enum DiagnosticSeverity {
    Error = 0,
    Warning = 1,
    Information = 2,
    Hint = 3,
  }

  export enum ConfigurationTarget {
    Global = 1,
    Workspace = 2,
    WorkspaceFolder = 3,
  }

  export enum TextEditorRevealType {
    Default = 0,
    InCenter = 1,
    InCenterIfOutsideViewport = 2,
    AtTop = 3,
  }

  export class Diagnostic {
    range: Range;
    message: string;
    severity: DiagnosticSeverity;
    source?: string;
    code?: string | number;
    constructor(range: Range, message: string, severity?: DiagnosticSeverity);
  }

  export interface DiagnosticCollection extends Disposable {
    set(uri: Uri, diagnostics: readonly Diagnostic[] | undefined): void;
    delete(uri: Uri): void;
    clear(): void;
  }

  export interface StatusBarItem extends Disposable {
    text: string;
    tooltip: string | MarkdownString | undefined;
    command: string | undefined;
    backgroundColor: ThemeColor | undefined;
    color: string | ThemeColor | undefined;
    show(): void;
    hide(): void;
  }

  export interface OutputChannel extends Disposable {
    appendLine(value: string): void;
    show(preserveFocus?: boolean): void;
  }

  export interface TextDocument {
    readonly uri: Uri;
    readonly fileName: string;
    readonly lineCount: number;
    getText(range?: Range): string;
    lineAt(line: number): { readonly text: string; readonly range: Range };
  }

  export interface TextEditor {
    readonly document: TextDocument;
    selection: Selection;
    revealRange(range: Range, revealType?: TextEditorRevealType): void;
    setDecorations(decorationType: TextEditorDecorationType, rangesOrOptions: readonly Range[]): void;
  }

  export interface TextEditorDecorationType extends Disposable {}

  export class WorkspaceEdit {
    replace(uri: Uri, range: Range, newText: string): void;
  }

  export interface Webview {
    options: { enableScripts?: boolean; localResourceRoots?: readonly Uri[] };
    html: string;
    postMessage(message: unknown): Thenable<boolean>;
    readonly onDidReceiveMessage: Event<unknown>;
  }

  export interface WebviewPanel extends Disposable {
    title: string;
    readonly webview: Webview;
    reveal(viewColumn?: ViewColumn, preserveFocus?: boolean): void;
    readonly onDidDispose: Event<void>;
  }

  export interface CustomTextEditorProvider {
    resolveCustomTextEditor(
      document: TextDocument,
      webviewPanel: WebviewPanel,
      token: unknown
    ): Thenable<void> | void;
  }

  export class CodeLens {
    range: Range;
    command?: { title: string; command: string; arguments?: unknown[] };
    constructor(range: Range, command?: { title: string; command: string; arguments?: unknown[] });
  }

  export interface CodeLensProvider {
    provideCodeLenses(document: TextDocument): CodeLens[] | Thenable<CodeLens[]>;
  }

  export interface FileSystemWatcher extends Disposable {
    readonly onDidChange: Event<Uri>;
    readonly onDidCreate: Event<Uri>;
    readonly onDidDelete: Event<Uri>;
  }

  export interface QuickPickItem {
    label: string;
    description?: string;
    detail?: string;
    action?: string;
  }

  export interface WorkspaceConfiguration {
    get<T>(section: string): T | undefined;
    get<T>(section: string, defaultValue: T): T;
    update(
      section: string,
      value: unknown,
      configurationTarget?: ConfigurationTarget | boolean
    ): Thenable<void>;
  }

  export interface ExtensionContext {
    readonly subscriptions: Disposable[];
    readonly extensionUri: Uri;
    readonly extensionPath: string;
  }

  export namespace env {
    export const language: string;
    export const clipboard: {
      writeText(value: string): Thenable<void>;
    };
    export function asExternalUri(target: Uri): Thenable<Uri>;
    export function openExternal(target: Uri): Thenable<boolean>;
  }

  export namespace window {
    export const activeColorTheme: { readonly kind: ColorThemeKind };
    export const activeTextEditor: TextEditor | undefined;
    export const visibleTextEditors: readonly TextEditor[];
    export const onDidChangeActiveColorTheme: Event<{ readonly kind: ColorThemeKind }>;
    export const onDidChangeActiveTextEditor: Event<TextEditor | undefined>;
    export const onDidChangeTextEditorSelection: Event<{
      readonly textEditor: TextEditor;
      readonly selections: readonly Selection[];
    }>;

    export function createOutputChannel(name: string): OutputChannel;
    export function createStatusBarItem(
      alignment?: StatusBarAlignment,
      priority?: number
    ): StatusBarItem;
    export function createWebviewPanel(
      viewType: string,
      title: string,
      showOptions: ViewColumn | { viewColumn: ViewColumn; preserveFocus?: boolean },
      options?: { enableScripts?: boolean; retainContextWhenHidden?: boolean }
    ): WebviewPanel;
    export function registerCustomEditorProvider(
      viewType: string,
      provider: CustomTextEditorProvider,
      options?: {
        webviewOptions?: { retainContextWhenHidden?: boolean };
        supportsMultipleEditorsPerDocument?: boolean;
      }
    ): Disposable;
    export function createTextEditorDecorationType(options: {
      backgroundColor?: string;
      isWholeLine?: boolean;
    }): TextEditorDecorationType;
    export function showTextDocument(
      document: TextDocument,
      column?: ViewColumn
    ): Thenable<TextEditor>;
    export function showInformationMessage<T extends string>(
      message: string,
      ...items: T[]
    ): Thenable<T | undefined>;
    export function showWarningMessage<T extends string>(
      message: string,
      ...items: T[]
    ): Thenable<T | undefined>;
    export function showErrorMessage<T extends string>(
      message: string,
      ...items: T[]
    ): Thenable<T | undefined>;
    export function showQuickPick<T extends QuickPickItem>(
      items: readonly T[],
      options?: { title?: string; placeHolder?: string }
    ): Thenable<T | undefined>;
    export function showInputBox(options?: {
      title?: string;
      prompt?: string;
      value?: string;
      placeHolder?: string;
      validateInput?: (value: string) => string | undefined | null;
    }): Thenable<string | undefined>;
    export function showSaveDialog(options?: {
      defaultUri?: Uri;
    }): Thenable<Uri | undefined>;
  }

  export namespace workspace {
    export const fs: {
      readFile(uri: Uri): Thenable<Uint8Array>;
      writeFile(uri: Uri, content: Uint8Array): Thenable<void>;
    };
    export const onDidChangeTextDocument: Event<{
      readonly document: TextDocument;
      readonly contentChanges: readonly unknown[];
    }>;
    export const onDidChangeConfiguration: Event<{
      affectsConfiguration(section: string): boolean;
    }>;
    export function getConfiguration(section?: string): WorkspaceConfiguration;
    export function openTextDocument(
      uriOrOptions: Uri | { language?: string; content?: string }
    ): Thenable<TextDocument>;
    export function applyEdit(edit: WorkspaceEdit): Thenable<boolean>;
    export function findFiles(
      include: string,
      exclude?: string,
      maxResults?: number
    ): Thenable<Uri[]>;
    export function createFileSystemWatcher(globPattern: string): FileSystemWatcher;
  }

  export namespace languages {
    export function createDiagnosticCollection(name?: string): DiagnosticCollection;
    export function registerCodeLensProvider(
      selector: Array<{ pattern: string }>,
      provider: CodeLensProvider
    ): Disposable;
  }

  export namespace commands {
    export function registerCommand(
      command: string,
      callback: (...args: unknown[]) => unknown
    ): Disposable;
    export function executeCommand<T = unknown>(
      command: string,
      ...rest: unknown[]
    ): Thenable<T | undefined>;
  }
}
