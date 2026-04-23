const { Op } = require("sequelize");
const { AttendanceRequest, Attendance, Student, Teacher, Class, Subject, User } = require("../models");

const getLocalToday = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const canTeacherManageClass = async (userId, classId) => {
  const teacher = await Teacher.findOne({ where: { userId } });
  if (!teacher) return false;
  const classData = await Class.findByPk(classId);
  if (!classData) return false;
  return classData.classTeacherId === teacher.id;
};

const resolveMarkerTeacherId = async (user) => {
  if (user.role !== "teacher") return null;
  const teacher = await Teacher.findOne({ where: { userId: user.id } });
  return teacher ? teacher.id : null;
};

const createAttendanceRequest = async (req, res) => {
  try {
    const { requestedStatus, reason, subjectId } = req.body;
    const today = getLocalToday();

    const student = await Student.findOne({ where: { userId: req.user.id } });
    if (!student) {
      return res.status(404).json({ message: "Student profile not found" });
    }

    const existingForToday = await AttendanceRequest.findOne({
      where: {
        studentId: student.id,
        date: today
      }
    });
    if (existingForToday) {
      return res.status(409).json({ message: "You have already submitted an attendance request for today" });
    }

    const request = await AttendanceRequest.create({
      studentId: student.id,
      classId: student.classId,
      subjectId: subjectId || null,
      date: today,
      requestedStatus: requestedStatus || "present",
      reason: reason || null,
      status: "pending",
      requestedBy: req.user.id
    });

    res.status(201).json({ message: "Attendance request submitted", request });
  } catch (e) {
    res.status(500).json({ message: "Error", error: e.message });
  }
};

const getMyAttendanceRequests = async (req, res) => {
  try {
    const student = await Student.findOne({ where: { userId: req.user.id } });
    if (!student) return res.status(404).json({ message: "Student profile not found" });

    const requests = await AttendanceRequest.findAll({
      where: { studentId: student.id },
      include: [
        { model: Subject, as: "subject", attributes: ["id", "name", "code"] },
        { model: User, as: "reviewer", attributes: ["id", "firstName", "lastName"] }
      ],
      order: [["createdAt", "DESC"]]
    });

    res.json({ requests });
  } catch (e) {
    res.status(500).json({ message: "Error", error: e.message });
  }
};

const getPendingAttendanceRequests = async (req, res) => {
  try {
    const where = { status: "pending" };
    if (req.user.role === "teacher") {
      const teacher = await Teacher.findOne({ where: { userId: req.user.id } });
      if (!teacher) return res.status(404).json({ message: "Teacher profile not found" });
      const classes = await Class.findAll({ where: { classTeacherId: teacher.id }, attributes: ["id"] });
      const classIds = classes.map((c) => c.id);
      where.classId = classIds.length > 0 ? { [Op.in]: classIds } : -1;
    }

    const requests = await AttendanceRequest.findAll({
      where,
      include: [
        {
          model: Student,
          as: "student",
          attributes: ["id", "rollNumber", "classId"],
          include: [{ model: User, as: "userAccount", attributes: ["firstName", "lastName", "email"] }]
        },
        { model: Class, as: "class", attributes: ["id", "name", "section"] },
        { model: Subject, as: "subject", attributes: ["id", "name", "code"] }
      ],
      order: [["createdAt", "ASC"]]
    });

    res.json({ requests });
  } catch (e) {
    res.status(500).json({ message: "Error", error: e.message });
  }
};

const approveAttendanceRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const { reviewRemark } = req.body;
    const request = await AttendanceRequest.findByPk(id);
    if (!request) return res.status(404).json({ message: "Request not found" });
    if (request.status !== "pending") {
      return res.status(400).json({ message: "Only pending requests can be approved" });
    }

    if (req.user.role === "teacher") {
      const allowed = await canTeacherManageClass(req.user.id, request.classId);
      if (!allowed) {
        return res.status(403).json({ message: "You can only review requests for your assigned class" });
      }
    }

    const markerTeacherId = await resolveMarkerTeacherId(req.user);
    const [attendance, created] = await Attendance.findOrCreate({
      where: {
        studentId: request.studentId,
        subjectId: request.subjectId || null,
        date: request.date
      },
      defaults: {
        classId: request.classId,
        subjectId: request.subjectId || null,
        studentId: request.studentId,
        date: request.date,
        status: request.requestedStatus,
        remarks: request.reason || null,
        markedBy: markerTeacherId
      }
    });

    if (!created) {
      await attendance.update({
        status: request.requestedStatus,
        remarks: request.reason || attendance.remarks,
        markedBy: markerTeacherId
      });
    }

    await request.update({
      status: "approved",
      reviewedBy: req.user.id,
      reviewedAt: new Date(),
      reviewRemark: reviewRemark || null
    });

    res.json({ message: "Attendance request approved", request, attendance });
  } catch (e) {
    res.status(500).json({ message: "Error", error: e.message });
  }
};

const rejectAttendanceRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const { reviewRemark } = req.body;
    const request = await AttendanceRequest.findByPk(id);
    if (!request) return res.status(404).json({ message: "Request not found" });
    if (request.status !== "pending") {
      return res.status(400).json({ message: "Only pending requests can be rejected" });
    }

    if (req.user.role === "teacher") {
      const allowed = await canTeacherManageClass(req.user.id, request.classId);
      if (!allowed) {
        return res.status(403).json({ message: "You can only review requests for your assigned class" });
      }
    }

    await request.update({
      status: "rejected",
      reviewedBy: req.user.id,
      reviewedAt: new Date(),
      reviewRemark: reviewRemark || null
    });

    res.json({ message: "Attendance request rejected", request });
  } catch (e) {
    res.status(500).json({ message: "Error", error: e.message });
  }
};

module.exports = {
  createAttendanceRequest,
  getMyAttendanceRequests,
  getPendingAttendanceRequests,
  approveAttendanceRequest,
  rejectAttendanceRequest
};
