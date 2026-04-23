const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const AttendanceRequest = sequelize.define("AttendanceRequest", {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  studentId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: "students",
      key: "id"
    }
  },
  classId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: "classes",
      key: "id"
    }
  },
  subjectId: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: "subjects",
      key: "id"
    }
  },
  date: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  requestedStatus: {
    type: DataTypes.ENUM("present", "absent"),
    allowNull: false,
    defaultValue: "present"
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  status: {
    type: DataTypes.ENUM("pending", "approved", "rejected"),
    allowNull: false,
    defaultValue: "pending"
  },
  requestedBy: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: "users",
      key: "id"
    }
  },
  reviewedBy: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: "users",
      key: "id"
    }
  },
  reviewedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  reviewRemark: {
    type: DataTypes.TEXT,
    allowNull: true
  }
}, {
  tableName: "attendance_requests",
  timestamps: true,
  underscored: true,
  indexes: [
    {
      fields: ["student_id", "date"]
    },
    {
      fields: ["status", "class_id"]
    }
  ]
});

module.exports = AttendanceRequest;
