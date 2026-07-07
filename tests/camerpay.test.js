const db = require('../src/config/database');
const { camerpayService } = require('../src/services/camerpayService');

// Spy on methods
const getPoolSpy = vi.spyOn(db, 'getPool');
const createPaymentSpy = vi.spyOn(camerpayService, 'createPayment');
const refundPaymentSpy = vi.spyOn(camerpayService, 'refundPayment');
const verifyWebhookSignatureSpy = vi.spyOn(camerpayService, 'verifyWebhookSignature');

const { mockRequest, mockResponse } = require('./helpers');
const camerpayController = require('../src/controllers/camerpayController');

// Define mock DB pool and client
const mockClient = {
  query: vi.fn(),
  release: vi.fn(),
};
const mockPool = {
  connect: vi.fn().mockResolvedValue(mockClient),
  query: vi.fn(),
};

describe('CamerPay Controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getPoolSpy.mockReturnValue(mockPool);
    mockClient.query.mockReset();
    mockClient.release.mockReset();
    mockPool.query.mockReset();
    mockPool.connect.mockResolvedValue(mockClient);

    mockClient.query.mockResolvedValue({ rowCount: 0, rows: [] });
    mockPool.query.mockResolvedValue({ rowCount: 0, rows: [] });
  });

  describe('initiatePayment', () => {
    const mockAccount = {
      id: 'acc-uuid',
      user_id: 'user-uuid',
      account_number: 'BMS-ECO-123',
      balance: '1000',
      status: 'active',
      bank_name: 'ECOBANK',
    };

    it('should complete a payment successfully', async () => {
      const req = mockRequest({
        user: { id: 'user-uuid' },
        body: { account_number: 'BMS-ECO-123', amount: 500, method: 'momo', phone: '699000111' },
      });
      const res = mockResponse();

      createPaymentSpy.mockResolvedValueOnce({ reference: 'CP-REF-1', status: 'completed' });

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT')) return Promise.resolve();
        if (sql.includes('SELECT a.*, b.name')) return Promise.resolve({ rowCount: 1, rows: [mockAccount] });
        if (sql.includes('INSERT INTO camerpay_payments')) return Promise.resolve({ rows: [{ id: 'cp-uuid' }] });
        if (sql.includes('INSERT INTO transactions')) return Promise.resolve({ rows: [{ id: 'tx-uuid' }] });
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.initiatePayment(req, res);

      expect(createPaymentSpy).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, data: expect.objectContaining({ new_balance: 1500 }) })
      );
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
    });

    it('should return 400 if account_number is missing', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, body: { amount: 500 } });
      const res = mockResponse();

      await camerpayController.initiatePayment(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'MISSING_ACCOUNT_NUMBER' }));
    });

    it('should return 400 if amount is below the minimum', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, body: { account_number: 'BMS-ECO-123', amount: 10 } });
      const res = mockResponse();

      await camerpayController.initiatePayment(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'AMOUNT_TOO_LOW' }));
    });

    it('should return 400 if amount exceeds the maximum', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, body: { account_number: 'BMS-ECO-123', amount: 10000000 } });
      const res = mockResponse();

      await camerpayController.initiatePayment(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'AMOUNT_EXCEEDS_LIMIT' }));
    });

    it('should return 404 and ROLLBACK if account is not found', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, body: { account_number: 'BMS-ECO-123', amount: 500 } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT a.*, b.name')) return Promise.resolve({ rowCount: 0, rows: [] });
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.initiatePayment(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'ACCOUNT_NOT_FOUND' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('should return 403 and ROLLBACK if account does not belong to the user', async () => {
      const req = mockRequest({ user: { id: 'other-user' }, body: { account_number: 'BMS-ECO-123', amount: 500 } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT a.*, b.name')) return Promise.resolve({ rowCount: 1, rows: [mockAccount] });
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.initiatePayment(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'FORBIDDEN' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('should return 400 and ROLLBACK if account is not active', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, body: { account_number: 'BMS-ECO-123', amount: 500 } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT a.*, b.name')) {
          return Promise.resolve({ rowCount: 1, rows: [{ ...mockAccount, status: 'suspended' }] });
        }
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.initiatePayment(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'ACCOUNT_INACTIVE' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('should return 502 and ROLLBACK if the CamerPay API call fails', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, body: { account_number: 'BMS-ECO-123', amount: 500 } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT a.*, b.name')) return Promise.resolve({ rowCount: 1, rows: [mockAccount] });
        return Promise.resolve({ rowCount: 0, rows: [] });
      });
      createPaymentSpy.mockRejectedValueOnce(Object.assign(new Error('Gateway down'), { payload: null }));

      await camerpayController.initiatePayment(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'PAYMENT_GATEWAY_ERROR' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('should short-circuit and return 200 if idempotency_key matches a completed payment', async () => {
      const req = mockRequest({
        user: { id: 'user-uuid' },
        body: { account_number: 'BMS-ECO-123', amount: 500, idempotency_key: 'idemp-1' },
      });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT')) return Promise.resolve();
        if (sql.includes('SELECT id, status FROM camerpay_payments')) {
          return Promise.resolve({ rowCount: 1, rows: [{ id: 'cp-existing', status: 'completed' }] });
        }
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.initiatePayment(req, res);

      expect(createPaymentSpy).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, data: { payment_id: 'cp-existing' } })
      );
    });
  });

  describe('verifyPayment', () => {
    it('should return payment status if found and owned by the user', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, params: { reference: 'PAY-1' } });
      const res = mockResponse();

      mockPool.query.mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ reference: 'PAY-1', amount: '500', currency: 'XAF', tx_status: 'completed', created_at: '2026-01-01' }],
      });

      await camerpayController.verifyPayment(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, data: expect.objectContaining({ reference: 'PAY-1', amount: 500 }) })
      );
    });

    it('should return 404 if the payment is not found for this user', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, params: { reference: 'PAY-404' } });
      const res = mockResponse();

      mockPool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

      await camerpayController.verifyPayment(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'PAYMENT_NOT_FOUND' }));
    });
  });

  describe('getPaymentHistory', () => {
    it('should return the paginated payment history for the current user', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, query: {} });
      const res = mockResponse();

      mockPool.query.mockImplementation((sql) => {
        if (sql.includes('COUNT(*)')) return Promise.resolve({ rows: [{ count: '1' }] });
        return Promise.resolve({
          rows: [{ reference: 'PAY-1', amount: '500', currency: 'XAF', status: 'completed', created_at: '2026-01-01' }],
        });
      });

      await camerpayController.getPaymentHistory(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, pagination: expect.objectContaining({ total: 1 }) })
      );
    });
  });

  describe('refundPayment', () => {
    const mockPaymentRow = {
      id: 'cp-uuid',
      reference: 'PAY-1',
      transaction_id: 'tx-uuid',
      account_number: 'BMS-ECO-123',
      camerpay_reference: 'CP-REF-1',
      amount: '500',
      status: 'completed',
      balance: '1000',
    };

    it('should process a refund successfully', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, params: { reference: 'PAY-1' } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('COMMIT')) return Promise.resolve();
        if (sql.includes('SELECT cp.*, a.balance')) return Promise.resolve({ rowCount: 1, rows: [mockPaymentRow] });
        return Promise.resolve({ rowCount: 1, rows: [] });
      });
      refundPaymentSpy.mockResolvedValueOnce({ status: 'refunded' });

      await camerpayController.refundPayment(req, res);

      expect(refundPaymentSpy).toHaveBeenCalledWith('CP-REF-1', 500);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, data: expect.objectContaining({ new_balance: 500 }) })
      );
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
    });

    it('should return 404 and ROLLBACK if the payment is not found', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, params: { reference: 'PAY-404' } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT cp.*, a.balance')) return Promise.resolve({ rowCount: 0, rows: [] });
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.refundPayment(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'PAYMENT_NOT_FOUND' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('should return 400 and ROLLBACK if payment status is not completed', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, params: { reference: 'PAY-1' } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT cp.*, a.balance')) {
          return Promise.resolve({ rowCount: 1, rows: [{ ...mockPaymentRow, status: 'refunded' }] });
        }
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.refundPayment(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_PAYMENT_STATUS' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('should return 400 and ROLLBACK if the account balance is insufficient', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, params: { reference: 'PAY-1' } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT cp.*, a.balance')) {
          return Promise.resolve({ rowCount: 1, rows: [{ ...mockPaymentRow, balance: '100' }] });
        }
        return Promise.resolve({ rowCount: 0, rows: [] });
      });

      await camerpayController.refundPayment(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INSUFFICIENT_FUNDS' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('should return 502 and ROLLBACK if the CamerPay refund API call fails', async () => {
      const req = mockRequest({ user: { id: 'user-uuid' }, params: { reference: 'PAY-1' } });
      const res = mockResponse();

      mockClient.query.mockImplementation((sql) => {
        if (sql.includes('BEGIN') || sql.includes('ROLLBACK')) return Promise.resolve();
        if (sql.includes('SELECT cp.*, a.balance')) return Promise.resolve({ rowCount: 1, rows: [mockPaymentRow] });
        return Promise.resolve({ rowCount: 0, rows: [] });
      });
      refundPaymentSpy.mockRejectedValueOnce(new Error('Gateway refund failed'));

      await camerpayController.refundPayment(req, res);

      expect(res.status).toHaveBeenCalledWith(502);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'PAYMENT_GATEWAY_ERROR' }));
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    });
  });

  describe('handleWebhook', () => {
    it('should reject the webhook with 401 when the signature is invalid (fail-closed)', async () => {
      const req = mockRequest({
        headers: { 'x-camerpay-signature': 'bad-signature' },
        body: { event: 'payment.completed', data: { reference: 'CP-REF-1' } },
      });
      const res = mockResponse();

      verifyWebhookSignatureSpy.mockReturnValueOnce(false);

      await camerpayController.handleWebhook(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_SIGNATURE' }));
      expect(mockPool.query).not.toHaveBeenCalled();
    });

    it('should process the event and update payment/transaction status when the signature is valid', async () => {
      const req = mockRequest({
        headers: { 'x-camerpay-signature': 'good-signature' },
        body: { event: 'payment.completed', data: { id: 'evt-1', reference: 'CP-REF-1' } },
      });
      const res = mockResponse();

      verifyWebhookSignatureSpy.mockReturnValueOnce(true);

      await camerpayController.handleWebhook(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO camerpay_webhook_events'),
        expect.any(Array)
      );
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE camerpay_payments'),
        expect.arrayContaining(['completed', expect.any(String), 'CP-REF-1'])
      );
    });
  });

  describe('adminListPayments', () => {
    it('should return the paginated list of all payments', async () => {
      const req = mockRequest({ user: { id: 'admin-uuid', role: 'admin' }, query: {} });
      const res = mockResponse();

      mockPool.query.mockImplementation((sql) => {
        if (sql.includes('COUNT(*)')) return Promise.resolve({ rows: [{ count: '1' }] });
        return Promise.resolve({
          rows: [{ id: 'cp-1', user_id: 'u1', email: 'u1@example.com', amount: '500', status: 'completed' }],
        });
      });

      await camerpayController.adminListPayments(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, pagination: expect.objectContaining({ total: 1 }) })
      );
    });
  });
});
