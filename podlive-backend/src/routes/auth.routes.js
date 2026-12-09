const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');

router.post('/send-otp', authController.sendRegisterOtp);
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/refresh', authController.refreshToken);
router.post('/sso/cheetchat', authController.cheetchatSso);
router.get('/check-handle/:handle', authController.checkHandle);

module.exports = router;
