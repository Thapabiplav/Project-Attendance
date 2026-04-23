const express = require("express");
const { body, param, validationResult } = require("express-validator");
const { authenticate, authorize } = require("../middleware/authMiddleware");
const attendanceRequestController = require("../controllers/attendanceRequest.controller");

const router = express.Router();

const validateRequest = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  next();
};

const createRequestValidation = [
  body("requestedStatus")
    .optional()
    .isIn(["present", "absent"])
    .withMessage("requestedStatus must be present or absent"),
  body("reason").optional().isString(),
  body("subjectId").optional({ nullable: true }).isNumeric().withMessage("subjectId must be a number")
];

const reviewValidation = [
  param("id").isNumeric().withMessage("Valid request id required"),
  body("reviewRemark").optional().isString()
];

router.post(
  "/",
  authenticate,
  authorize("student"),
  createRequestValidation,
  validateRequest,
  attendanceRequestController.createAttendanceRequest
);

router.get(
  "/my",
  authenticate,
  authorize("student"),
  attendanceRequestController.getMyAttendanceRequests
);

router.get(
  "/pending",
  authenticate,
  authorize("admin", "teacher"),
  attendanceRequestController.getPendingAttendanceRequests
);

router.patch(
  "/:id/approve",
  authenticate,
  authorize("admin", "teacher"),
  reviewValidation,
  validateRequest,
  attendanceRequestController.approveAttendanceRequest
);

router.patch(
  "/:id/reject",
  authenticate,
  authorize("admin", "teacher"),
  reviewValidation,
  validateRequest,
  attendanceRequestController.rejectAttendanceRequest
);

module.exports = router;
