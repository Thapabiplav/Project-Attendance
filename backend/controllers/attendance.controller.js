const { Attendance, Student, User, Subject, Class, Teacher } = require("../models");

const markAttendance = async (req, res) => {
  try {
    const { studentId, subjectId, date, status, remarks, classId } = req.body;
    const teacherId = req.user.id;

    const student = await Student.findByPk(studentId);
    if (!student) return res.status(404).json({ message: "Student not found" });
    const resolvedClassId = classId != null && classId !== "" ? parseInt(classId, 10) : student.classId;
    if (!resolvedClassId) return res.status(400).json({ message: "classId is required (student has no class)" });

    // Verify teacher has access to this class
    if (req.user.role === "teacher") {
      const teacher = await Teacher.findOne({ where: { userId: teacherId } });
      if (!teacher) return res.status(403).json({ message: "Teacher profile not found" });
      const classData = await Class.findByPk(resolvedClassId);
      if (!classData || classData.classTeacherId !== teacher.id) {
        return res.status(403).json({ message: "You can only mark attendance for your assigned class" });
      }
    }

    const [attendance, created] = await Attendance.findOrCreate({
      where: { studentId, subjectId: subjectId || null, date },
      defaults: { status: status || "present", remarks, markedBy: teacherId, classId: resolvedClassId }
    });

    if (!created) {
      await attendance.update({ status: status || attendance.status, remarks: remarks || attendance.remarks, markedBy: teacherId });
    }

    res.json({ message: created ? "Attendance marked" : "Attendance updated", attendance });
  } catch (e) { res.status(500).json({ message: "Error", error: e.message }); }
};

const markBulkAttendance = async (req, res) => {
  try {
    const { attendances, date, subjectId, classId, studentIds, status: defaultStatus } = req.body;
    const teacherId = req.user.id;

    // Verify teacher has access to this class
    if (req.user.role === "teacher" && classId) {
      const teacher = await Teacher.findOne({ where: { userId: teacherId } });
      if (!teacher) return res.status(403).json({ message: "Teacher profile not found" });
      const classData = await Class.findByPk(classId);
      if (!classData || classData.classTeacherId !== teacher.id) {
        return res.status(403).json({ message: "You can only mark attendance for your assigned class" });
      }
    }

    const results = [];
    let attendanceList = attendances;
    
    // Handle both formats: [{studentId, status, remarks}] or [studentId, studentId, ...]
    if (!attendances && studentIds && Array.isArray(studentIds)) {
      attendanceList = studentIds.map(id => ({ studentId: id, status: defaultStatus || "present" }));
    }

    for (const { studentId, status, remarks } of attendanceList) {
      const student = await Student.findByPk(studentId);
      if (!student) continue;
      const resolvedClassId = classId || student.classId;
      const [attendance, created] = await Attendance.findOrCreate({
        where: { studentId, subjectId: subjectId || null, date },
        defaults: { status: status || "present", remarks, markedBy: teacherId, classId: resolvedClassId }
      });
      if (!created) await attendance.update({ status: status || attendance.status, remarks: remarks || attendance.remarks, markedBy: teacherId });
      results.push({ studentId, status: attendance.status });
    }

    res.json({ message: "Bulk attendance marked", results });
  } catch (e) { res.status(500).json({ message: "Error", error: e.message }); }
};

const getStudentAttendance = async (req, res) => {
  try {
    const { id } = req.params;
    const { startDate, endDate, subjectId } = req.query;

    let studentPk = parseInt(id, 10);
    if (req.user.role === "student") {
      const me = await Student.findOne({ where: { userId: req.user.id } });
      if (!me) return res.status(404).json({ message: "Student profile not found" });
      if (studentPk !== me.id) return res.status(403).json({ message: "Access denied" });
      studentPk = me.id;
    }

    const where = { studentId: studentPk };
    if (startDate && endDate) where.date = { between: [startDate, endDate] };
    if (subjectId) where.subjectId = subjectId;

    const attendance = await Attendance.findAll({
      where,
      include: [
        { model: Class, as: "class", attributes: ["id", "name", "section"] },
        { model: Subject, as: "subject", attributes: ["id", "name", "code"] },
        { model: Student, as: "student", include: [{ model: User, as: "userAccount", attributes: ["firstName", "lastName"] }] }
      ],
      order: [["date", "DESC"]]
    });

    res.json({ attendance });
  } catch (e) { res.status(500).json({ message: "Error", error: e.message }); }
};

const getClassAttendance = async (req, res) => {
  try {
    const { id } = req.params;
    const { date, subjectId } = req.query;

    // Verify teacher has access to this class
    if (req.user.role === "teacher") {
      const teacher = await Teacher.findOne({ where: { userId: req.user.id } });
      if (teacher) {
        const classData = await Class.findByPk(id);
        if (!classData || classData.classTeacherId !== teacher.id) {
          return res.status(403).json({ message: "You can only view attendance for your assigned class" });
        }
      }
    }

    const students = await Student.findAll({ where: { classId: id } });
    const studentIds = students.map(s => s.id);

    const where = { studentId: studentIds };
    if (date) where.date = date;
    if (subjectId) where.subjectId = subjectId;

    const attendance = await Attendance.findAll({
      where,
      include: [
        { model: Student, as: "student", include: [{ model: User, as: "userAccount", attributes: ["firstName", "lastName", "email"] }] },
        { model: Subject, as: "subject", attributes: ["id", "name", "code"] }
      ]
    });

    res.json({ attendance, totalStudents: students.length });
  } catch (e) { res.status(500).json({ message: "Error", error: e.message }); }
};

const getTeacherClasses = async (req, res) => {
  try {
    if (req.user.role !== "teacher") {
      return res.status(403).json({ message: "Only teachers can access this endpoint" });
    }

    const teacher = await Teacher.findOne({ where: { userId: req.user.id } });
    if (!teacher) return res.status(404).json({ message: "Teacher profile not found" });

    const classes = await Class.findAll({
      where: { classTeacherId: teacher.id },
      include: [{ model: Student, as: "students", attributes: ["id"] }]
    });

    res.json({ classes });
  } catch (e) { res.status(500).json({ message: "Error", error: e.message }); }
};

const getAttendanceReports = async (req, res) => {
  try {
    const { classId, startDate, endDate, type } = req.query;

    // Teachers can only view their assigned classes
    let allowedClassIds = null;
    if (req.user.role === "teacher") {
      const teacher = await Teacher.findOne({ where: { userId: req.user.id } });
      if (!teacher) return res.status(404).json({ message: "Teacher profile not found" });
      const teacherClasses = await Class.findAll({ where: { classTeacherId: teacher.id }, attributes: ["id"] });
      allowedClassIds = teacherClasses.map(c => c.id);
      if (classId && !allowedClassIds.includes(parseInt(classId))) {
        return res.status(403).json({ message: "You can only view reports for your assigned class" });
      }
    }

    let where = {};
    if (classId) where.classId = parseInt(classId);
    if (startDate && endDate) where.date = { between: [startDate, endDate] };

    const attendance = await Attendance.findAll({
      where,
      include: [
        { model: Student, as: "student", include: [{ model: User, as: "userAccount", attributes: ["firstName", "lastName"] }] },
        { model: Class, as: "class", attributes: ["id", "name", "section"] }
      ],
      order: [["date", "DESC"]]
    });

    const total = attendance.length;
    const present = attendance.filter(a => a.status === "present").length;
    const absent = attendance.filter(a => a.status === "absent").length;
    const late = attendance.filter(a => a.status === "late").length;
    const excused = attendance.filter(a => a.status === "excused").length;

    const summary = {
      total,
      present,
      absent,
      late,
      excused,
      presentPercentage: total > 0 ? Math.round((present / total) * 100) : 0,
      absentPercentage: total > 0 ? Math.round((absent / total) * 100) : 0
    };

    // Group by date for daily reports
    const byDate = {};
    attendance.forEach(a => {
      const dateKey = a.date;
      if (!byDate[dateKey]) {
        byDate[dateKey] = { date: dateKey, present: 0, absent: 0, late: 0, excused: 0, total: 0 };
      }
      byDate[dateKey][a.status] = (byDate[dateKey][a.status] || 0) + 1;
      byDate[dateKey].total++;
    });

    res.json({ summary, dailyReport: Object.values(byDate), attendance });
  } catch (e) { res.status(500).json({ message: "Error", error: e.message }); }
};

module.exports = { markAttendance, markBulkAttendance, getStudentAttendance, getClassAttendance, getTeacherClasses, getAttendanceReports };