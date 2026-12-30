/** Insights endpoints (ADR 009) with a mocked service. */
jest.mock('../../src/services/InsightsService');
const insightsController = require('../../src/api/controllers/insights.controller');

describe('InsightsController', () => {
  let mockReq, mockRes;

  beforeEach(() => {
    mockReq = { query: {}, params: {}, userId: 'test-user-123' };
    mockRes = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    insightsController.insightsService = {
      getAccuracyByResult: jest.fn(), getPhaseDistribution: jest.fn(), getAccuracyByPhase: jest.fn(), getOpeningPerformance: jest.fn()
    };
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  describe('getAccuracyByResult()', () => {
    it('should get accuracy by result without color filter', async () => {
      const mockData = {
        overall: { accuracy: 75, games: 10 },
        wins: { accuracy: 82, games: 5 },
        draws: { accuracy: 78, games: 2 },
        losses: { accuracy: 65, games: 3 }
      };

      insightsController.insightsService.getAccuracyByResult.mockResolvedValue(mockData);

      await insightsController.getAccuracyByResult(mockReq, mockRes);

      expect(insightsController.insightsService.getAccuracyByResult).toHaveBeenCalledWith('test-user-123', { timeClass: null, color: null });
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        data: mockData
      });
    });

    it('should get accuracy by result with color filter', async () => {
      mockReq.query.color = 'white';

      insightsController.insightsService.getAccuracyByResult.mockResolvedValue({});

      await insightsController.getAccuracyByResult(mockReq, mockRes);

      expect(insightsController.insightsService.getAccuracyByResult).toHaveBeenCalledWith('test-user-123', { timeClass: null, color: 'white' });
    });

    it('should return 500 on error', async () => {
      insightsController.insightsService.getAccuracyByResult.mockRejectedValue(new Error('Accuracy error'));

      await insightsController.getAccuracyByResult(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Accuracy error'
      });
    });
  });

  describe('getPhaseDistribution()', () => {
    it('should get phase distribution without color filter', async () => {
      const mockData = {
        overall: {
          opening: { count: 2, percentage: 20 },
          middlegame: { count: 3, percentage: 30 },
          endgame: { count: 5, percentage: 50 }
        },
        totalGames: 10
      };

      insightsController.insightsService.getPhaseDistribution.mockResolvedValue(mockData);

      await insightsController.getPhaseDistribution(mockReq, mockRes);

      expect(insightsController.insightsService.getPhaseDistribution).toHaveBeenCalledWith('test-user-123', { timeClass: null, color: null });
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        data: mockData
      });
    });

    it('should get phase distribution with color filter', async () => {
      mockReq.query.color = 'black';

      insightsController.insightsService.getPhaseDistribution.mockResolvedValue({});

      await insightsController.getPhaseDistribution(mockReq, mockRes);

      expect(insightsController.insightsService.getPhaseDistribution).toHaveBeenCalledWith('test-user-123', { timeClass: null, color: 'black' });
    });

    it('should return 500 on error', async () => {
      insightsController.insightsService.getPhaseDistribution.mockRejectedValue(new Error('Phase error'));

      await insightsController.getPhaseDistribution(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Phase error'
      });
    });
  });

  describe('getAccuracyByPhase()', () => {
    it('should get accuracy by phase without color filter', async () => {
      const mockData = {
        opening: { accuracy: 85, gamesWithData: 10 },
        middlegame: { accuracy: 78, gamesWithData: 10 },
        endgame: { accuracy: 72, gamesWithData: 8 },
        totalGames: 10
      };

      insightsController.insightsService.getAccuracyByPhase.mockResolvedValue(mockData);

      await insightsController.getAccuracyByPhase(mockReq, mockRes);

      expect(insightsController.insightsService.getAccuracyByPhase).toHaveBeenCalledWith('test-user-123', { timeClass: null, color: null });
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        data: mockData
      });
    });

    it('should get accuracy by phase with color filter', async () => {
      mockReq.query.color = 'white';

      insightsController.insightsService.getAccuracyByPhase.mockResolvedValue({});

      await insightsController.getAccuracyByPhase(mockReq, mockRes);

      expect(insightsController.insightsService.getAccuracyByPhase).toHaveBeenCalledWith('test-user-123', { timeClass: null, color: 'white' });
    });

    it('should return 500 on error', async () => {
      insightsController.insightsService.getAccuracyByPhase.mockRejectedValue(new Error('Phase accuracy error'));

      await insightsController.getAccuracyByPhase(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Phase accuracy error'
      });
    });
  });

  describe('getOpeningPerformance()', () => {
    it('should get opening performance with default limit', async () => {
      const mockData = [
        { ecoCode: 'C42', name: 'Russian Game', games: 5, wins: 3, draws: 1, losses: 1, winRate: 60 },
        { ecoCode: 'B20', name: 'Sicilian Defense', games: 3, wins: 2, draws: 0, losses: 1, winRate: 67 }
      ];

      insightsController.insightsService.getOpeningPerformance.mockResolvedValue(mockData);

      await insightsController.getOpeningPerformance(mockReq, mockRes);

      expect(insightsController.insightsService.getOpeningPerformance).toHaveBeenCalledWith('test-user-123', 10, { timeClass: null, color: null });
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        data: mockData
      });
    });

    it('should get opening performance with custom limit', async () => {
      mockReq.query.limit = '5';

      insightsController.insightsService.getOpeningPerformance.mockResolvedValue([]);

      await insightsController.getOpeningPerformance(mockReq, mockRes);

      expect(insightsController.insightsService.getOpeningPerformance).toHaveBeenCalledWith('test-user-123', 5, { timeClass: null, color: null });
    });

    it('should get opening performance with color filter', async () => {
      mockReq.query.color = 'white';
      mockReq.query.limit = '15';

      insightsController.insightsService.getOpeningPerformance.mockResolvedValue([]);

      await insightsController.getOpeningPerformance(mockReq, mockRes);

      expect(insightsController.insightsService.getOpeningPerformance).toHaveBeenCalledWith('test-user-123', 15, { timeClass: null, color: 'white' });
    });

    it('should return 500 on error', async () => {
      insightsController.insightsService.getOpeningPerformance.mockRejectedValue(new Error('Opening error'));

      await insightsController.getOpeningPerformance(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        error: 'Opening error'
      });
    });
  });
});
