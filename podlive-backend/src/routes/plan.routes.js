const express = require('express');
const controller = require('../controllers/plan.controller');
const authMiddleware = require('../middleware/auth.middleware');
const router = express.Router();

router.get('/', controller.listPlans);
router.get('/status', authMiddleware, controller.getStatus);
router.post('/checkout', authMiddleware, controller.createCheckout);
router.post('/orders/:id/reference', authMiddleware, controller.submitReference);
router.post('/razorpay/order', authMiddleware, controller.createRazorpayOrder);
router.post('/razorpay/subscription', authMiddleware, controller.createRazorpaySubscription);
router.post('/razorpay/verify', authMiddleware, controller.verifyRazorpayPayment);

module.exports = router;
