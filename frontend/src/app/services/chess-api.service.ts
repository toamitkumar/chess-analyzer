import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface PerformanceData {
  overall?: {
    overallWinRate: number;
    avgAccuracy: number;
    totalGames?: number;
    totalBlunders: number;
    rating?: number;
  };
  white: {
    games: number;
    wins?: number;
    losses?: number;
    draws?: number;
    winRate: number;
    avgAccuracy: number;
    blunders: number;
  };
  black: {
    games: number;
    wins?: number;
    losses?: number;
    draws?: number;
    winRate: number;
    avgAccuracy: number;
    blunders: number;
  };
  recentGames?: Array<{
    opponent: string;
    result: 'win' | 'loss' | 'draw';
    color: 'white' | 'black';
    date: string;
  }>;
}

// Chess.com Insights Dashboard Interfaces (ADR 009)
export interface AccuracyByResultData {
  overall: { accuracy: number; games: number; avgCentipawnLoss?: number };
  wins: { accuracy: number; games: number; avgCentipawnLoss?: number };
  draws: { accuracy: number; games: number; avgCentipawnLoss?: number };
  losses: { accuracy: number; games: number; avgCentipawnLoss?: number };
}

export interface PhaseDistributionData {
  overall: {
    opening: { count: number; percentage: number };
    middlegame: { count: number; percentage: number };
    endgame: { count: number; percentage: number };
  };
  totalGames: number;
}

/** Which games Insights looks at; what is left out means all */
export interface GameChoice { timeClass?: string; color?: 'white' | 'black'; }

/** Accuracy is null when no game reached the phase */
export interface AccuracyByPhaseData { opening: PhaseAccuracy; middlegame: PhaseAccuracy; endgame: PhaseAccuracy; }
export interface PhaseAccuracy { accuracy: number | null; gamesWithData: number; }

export interface OpeningPerformanceData {
  ecoCode: string;
  name: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  drawRate: number;
  lossRate: number;
}

export interface InsightsApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

// Phase 5: Advanced Tactical Features (ADR 009)
export interface TacticalOpportunitiesData {
  total: number;
  found: number;
  missed: number;
  findRate: number;
  byType: {
    [key: string]: {
      total: number;
      found: number;
      missed: number;
      findRate: number;
    };
  };
}

export interface FreePiecesData {
  total: number;
  captured: number;
  missed: number;
  captureRate: number;
  byPiece: {
    [key: string]: {
      total: number;
      captured: number;
      missed: number;
      captureRate: number;
    };
  };
}

// Tournament import (ADR 011)
export type Color = 'white' | 'black';

export interface ImportRound {
  round: number;
  date: string | null;
  opponent: string;
  opponentRating: number | null;
  color: Color | null;
  outcome: 'win' | 'draw' | 'loss' | null;
  played: boolean;
  text: string;
  moves: string[] | null;
  links?: { lichess: string; chessCom: string } | null;
  movesCount?: number;
  errors: string[];
  warnings: string[];
  askColor?: boolean;
  ready?: boolean;
  gameId: number | null;
  unchanged: boolean;
}

export interface ImportCheck {
  id: string;
  name: string;
  timeControl: string | null;
  timeClass: 'classical' | 'rapid' | 'blitz' | null;
  startDate: string | null;
  endDate: string | null;
  notice: string | null;
  earlierEvent: { id: number; name: string } | null;
  player: { name: string; rating: number | null; performance: number | null; ratingChange: number | null; points: number | null; rank: number | null };
  ready: number;
  rounds: ImportRound[];
  unplaced: string[];
}

export interface ImportRequest {
  link: string;
  games: Record<number, string>;
  colors: Record<number, Color>;
  text?: string;
  eventId?: number | null;
}

export interface PgnFile { name: string; text: string }

/** A game of an event without a link; the first eight are what the user can correct */
export interface EventRow extends Pick<ImportRound, 'text' | 'round' | 'date' | 'opponentRating' | 'color' | 'links' | 'movesCount' | 'errors' | 'warnings' | 'askColor' | 'ready' | 'gameId' | 'unchanged'> {
  opponent: string | null;
  ownRating: number | null;
  result: '1-0' | '0-1' | '1/2-1/2' | null;
  /** Already stored in another tournament */
  elsewhere: boolean;
}

export interface EventCheck extends Pick<ImportCheck, 'name' | 'timeControl' | 'timeClass' | 'ready'> {
  errors: string[];
  warnings: string[];
  rounds: EventRow[];
}

export interface EventRequest {
  event: { name: string | null; timeControl: string | null; games: Array<Pick<EventRow, 'text' | 'round' | 'date' | 'opponent' | 'opponentRating' | 'ownRating' | 'color' | 'result'>> };
  files: PgnFile[];
}

export interface ImportJob {
  id: string;
  status: 'running' | 'done' | 'failed';
  total: number;
  done: number;
  current: number | null;
  games: Array<{ round: number; action: 'imported' | 'updated' | 'unchanged' | 'failed'; gameId?: number; problem?: string }>;
  error: string | null;
}

// Results of all rounds, with or without a PGN
export interface ResultRecord { games: number; wins: number; draws: number; losses: number; score: number; expected: number | null; }

export interface ResultSummary {
  total: ResultRecord;
  white: ResultRecord;
  black: ResultRecord;
  rated: ResultRecord;
  higher: ResultRecord;
  lower: ResultRecord;
  withPgn: number;
  played: number;
}

// Figures from the moves always say how many games they rest on
export interface MoveFigures { games: number; accuracy: number | null; blundersPerGame: number | null; }

/** A position or game to look at. Only a blunder has an id, and can be marked as studied. */
export interface StepItem { id?: number; date: string | null; round: number; link: string; text: string; }
export interface NextStep { title: string; why: string; advice?: string; practice?: { text: string; link: string }; items: StepItem[]; studied?: StepItem[]; }

export interface AnalysedGame {
  opening: string | null;
  links: { lichess: string; chessCom: string };
  analysed: boolean;
  accuracy: number | null;
  blunders: number;
  positions: Array<{ move: number; phase: string; played: string; better: string; link: string }>;
}

export interface TournamentResults {
  id: number;
  name: string;
  startDate: string | null;
  endDate: string | null;
  timeClass: string | null;
  chessResultsId: string | null;
  player: { rating: number | null; performance: number | null; ratingChange: number | null; rank: number | null } | null;
  rounds: Array<{
    round: number; date: string | null; opponent: string; opponentRating: number | null; ownRating: number | null; color: Color | null;
    outcome: 'win' | 'draw' | 'loss' | null; played: boolean; gameId: number | null; game: AnalysedGame | null;
  }>;
  results: ResultSummary;
  moves: MoveFigures;
}

export interface MonthResults {
  month: string;
  tournaments: number;
  results: ResultSummary;
  rating: number | null;
  ratingChange: number | null;
  moves: MoveFigures;
}

/** One time class (classical, rapid, blitz); classes are never mixed. */
export interface ClassReport {
  timeClass: string | null;
  tournaments: TournamentResults[];
  results: ResultSummary;
  months: MonthResults[];
  findings: string[];
  nextSteps: NextStep[];
  charts: Array<{ title: string; svg: string }>;
  moves: MoveFigures;
}

export interface TournamentReport {
  months: string[]; // every month there is, also outside the chosen period
  classes: ClassReport[];
}

/** Months as 2026-06, both included */
export interface Period { from?: string; to?: string; }

@Injectable({
  providedIn: 'root'
})
export class ChessApiService {
  // Use relative URL - works in both development (with proxy) and production
  private baseUrl = '/api';

  constructor(private http: HttpClient) {}

  getPerformanceData(): Observable<PerformanceData> {
    return this.http.get<PerformanceData>(`${this.baseUrl}/performance`);
  }

  getPlayerPerformanceData(): Observable<PerformanceData> {
    return this.http.get<PerformanceData>(`${this.baseUrl}/player-performance`);
  }

  getTrendsData(): Observable<any> {
    return this.http.get(`${this.baseUrl}/trends`);
  }

  getHeatmapData(): Observable<any> {
    return this.http.get(`${this.baseUrl}/heatmap`);
  }

  checkImport(request: ImportRequest): Observable<ImportCheck> {
    return this.http.post<ImportCheck>(`${this.baseUrl}/tournament-import/check`, request);
  }

  startImport(request: ImportRequest): Observable<ImportJob> {
    return this.http.post<ImportJob>(`${this.baseUrl}/tournament-import/start`, request);
  }

  checkEvent(request: EventRequest): Observable<EventCheck> {
    return this.http.post<EventCheck>(`${this.baseUrl}/tournament-import/check`, request);
  }

  startEvent(request: EventRequest): Observable<ImportJob> {
    return this.http.post<ImportJob>(`${this.baseUrl}/tournament-import/start`, request);
  }

  getImport(id: string): Observable<ImportJob> {
    return this.http.get<ImportJob>(`${this.baseUrl}/tournament-import/${id}`);
  }

  uploadPgnFile(file: File, userColor: 'white' | 'black' | null, tournamentId?: number): Observable<any> {
    const formData = new FormData();
    formData.append('pgn', file);
    if (userColor) {
      formData.append('userColor', userColor);
    }
    if (tournamentId) {
      formData.append('tournamentId', tournamentId.toString());
    }
    return this.http.post(`${this.baseUrl}/upload`, formData);
  }


  getGame(gameId: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/games/${gameId}`);
  }

  getGameAnalysis(gameId: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/games/${gameId}/analysis`);
  }

  getGamePerformance(gameId: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/games/${gameId}/performance`);
  }

  getGameAlternatives(gameId: number, moveNumber: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/games/${gameId}/alternatives/${moveNumber}`);
  }

  getGameAccuracy(gameId: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/games/${gameId}/accuracy`);
  }

  getGamePhases(gameId: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/games/${gameId}/phases`);
  }

  // Tournament API methods
  getTournaments(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/tournaments`);
  }

  getTournamentReport(period: Period = {}): Observable<TournamentReport> {
    return this.http.get<TournamentReport>(`${this.baseUrl}/tournaments/report`, { params: { ...period } });
  }

  setStudied(blunderId: number, studied: boolean): Observable<unknown> {
    return this.http.put(`${this.baseUrl}/blunders/${blunderId}/learned`, { learned: studied });
  }

  getCoachPage(period: Period, hideOpponents: boolean): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/tournaments/coach-page`, { params: { ...period, hideOpponents }, responseType: 'blob' });
  }

  getTournamentById(id: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/tournaments/${id}`);
  }

  getTournamentPerformance(id: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/tournaments/${id}/performance`);
  }

  getTournamentPlayerPerformance(id: number): Observable<any> {
    return this.http.get(`${this.baseUrl}/tournaments/${id}/player-performance`);
  }

  getTournamentGames(id: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/tournaments/${id}/games`);
  }

  // Blunders API methods
  getBlundersDashboard(only: GameChoice = {}): Observable<any> {
    return this.http.get(`${this.baseUrl}/blunders/dashboard`, { params: { ...only } });
  }

  getBlundersTimeline(startDate?: string, endDate?: string): Observable<any> {
    const params: any = {};
    if (startDate) params.startDate = startDate;
    if (endDate) params.endDate = endDate;
    return this.http.get(`${this.baseUrl}/blunders/timeline`, { params });
  }

  // ============================================
  // Chess.com Insights Dashboard API (ADR 009)
  // ============================================

  /**
   * Get accuracy breakdown by game result (win/draw/loss)
   * @param only One time class, one colour, or both
   */
  getAccuracyByResult(only: GameChoice = {}): Observable<InsightsApiResponse<AccuracyByResultData>> {
    const params = { ...only };
    return this.http.get<InsightsApiResponse<AccuracyByResultData>>(
      `${this.baseUrl}/insights/accuracy`,
      { params }
    );
  }

  /**
   * Get distribution of which game phase games typically end in
   * @param only One time class, one colour, or both
   */
  getPhaseDistribution(only: GameChoice = {}): Observable<InsightsApiResponse<PhaseDistributionData>> {
    const params = { ...only };
    return this.http.get<InsightsApiResponse<PhaseDistributionData>>(
      `${this.baseUrl}/insights/phases`,
      { params }
    );
  }

  /**
   * Get accuracy by game phase
   * @param only One time class, one colour, or both
   */
  getAccuracyByPhase(only: GameChoice = {}): Observable<InsightsApiResponse<AccuracyByPhaseData>> {
    const params = { ...only };
    return this.http.get<InsightsApiResponse<AccuracyByPhaseData>>(
      `${this.baseUrl}/insights/accuracy-by-phase`,
      { params }
    );
  }

  /**
   * Get performance statistics for most frequently played openings
   * @param limit Number of openings to return (default: 10)
   * @param only One time class, one colour, or both
   */
  getOpeningPerformance(limit: number = 10, only: GameChoice = {}): Observable<InsightsApiResponse<OpeningPerformanceData[]>> {
    const params = { limit, ...only };
    return this.http.get<InsightsApiResponse<OpeningPerformanceData[]>>(
      `${this.baseUrl}/insights/openings`,
      { params }
    );
  }

  // ============================================
  // Phase 5: Advanced Tactical Features (ADR 009)
  // ============================================

  /**
   * Get tactical opportunities statistics (found vs missed forks, pins, etc.)
   */
  getTacticalOpportunities(only: GameChoice = {}): Observable<InsightsApiResponse<TacticalOpportunitiesData>> {
    return this.http.get<InsightsApiResponse<TacticalOpportunitiesData>>(
      `${this.baseUrl}/insights/tactics/opportunities`,
      { params: { ...only } }
    );
  }

  /**
   * Get free pieces statistics (opponent blunders found vs missed)
   */
  getFreePieces(only: GameChoice = {}): Observable<InsightsApiResponse<FreePiecesData>> {
    return this.http.get<InsightsApiResponse<FreePiecesData>>(
      `${this.baseUrl}/insights/tactics/free-pieces`,
      { params: { ...only } }
    );
  }
}
