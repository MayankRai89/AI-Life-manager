import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import taskApi from "../../api/taskApi";

export const fetchTasks = createAsyncThunk(
  "tasks/fetchTasks",
  async (params = {}, { rejectWithValue }) => {
    try {
      const data = await taskApi.getTasks(params);
      return data.data?.tasks || data.tasks || [];
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to load tasks"
      );
    }
  }
);

export const addTask = createAsyncThunk(
  "tasks/addTask",
  async (taskData, { rejectWithValue }) => {
    try {
      const data = await taskApi.createTask(taskData);
      return data.data?.task || data.task || data;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to create task"
      );
    }
  }
);

export const editTask = createAsyncThunk(
  "tasks/editTask",
  async ({ id, taskData }, { rejectWithValue }) => {
    try {
      const data = await taskApi.updateTask(id, taskData);
      return data.data?.task || data.task || { _id: id, ...taskData };
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to update task"
      );
    }
  }
);

export const toggleStatus = createAsyncThunk(
  "tasks/toggleStatus",
  async ({ id, nextStatus }, { rejectWithValue }) => {
    try {
      const data = await taskApi.updateTaskStatus(id, nextStatus);
      return data.data?.task || { _id: id, status: nextStatus };
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to update task status"
      );
    }
  }
);

export const removeTask = createAsyncThunk(
  "tasks/removeTask",
  async (id, { rejectWithValue }) => {
    try {
      await taskApi.deleteTask(id);
      return id;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to delete task"
      );
    }
  }
);

const taskSlice = createSlice({
  name: "tasks",
  initialState: {
    tasks: [],
    selectedTask: null,
    loading: false,
    error: null,
    filter: {
      status: "all",
      priority: "all",
      category: "all",
      searchQuery: "",
    },
  },
  reducers: {
    setFilter: (state, action) => {
      state.filter = { ...state.filter, ...action.payload };
    },
    setSelectedTask: (state, action) => {
      state.selectedTask = action.payload;
    },
    updateTaskScoresFromAI: (state, action) => {
      const list = Array.isArray(action.payload)
        ? action.payload
        : action.payload?.scores || action.payload?.tasks || [];
      const scoreMap = new Map();
      const titleMap = new Map();
      list.forEach((item) => {
        const idKey = item.id || item.taskId || item._id;
        if (idKey) {
          scoreMap.set(String(idKey), item);
        }
        if (item.title) {
          titleMap.set(item.title.toLowerCase().trim(), item);
        }
      });
      state.tasks = state.tasks.map((t) => {
        const match =
          scoreMap.get(String(t._id)) ||
          titleMap.get(t.title?.toLowerCase().trim());
        if (match) {
          return {
            ...t,
            aiScore: match.score,
            aiReason: match.reason || t.aiReason,
          };
        }
        return t;
      });
    },
    resetTasksState: (state) => {
      state.tasks = [];
      state.selectedTask = null;
      state.loading = false;
      state.error = null;
    },
    clearTaskError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Fetch Tasks
      .addCase(fetchTasks.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchTasks.fulfilled, (state, action) => {
        state.loading = false;
        state.tasks = Array.isArray(action.payload) ? action.payload : [];
      })
      .addCase(fetchTasks.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || "Failed to load tasks";
      })
      // Add Task
      .addCase(addTask.fulfilled, (state, action) => {
        state.tasks.unshift(action.payload);
        state.error = null;
      })
      .addCase(addTask.rejected, (state, action) => {
        state.error = action.payload || "Failed to create task";
      })
      // Edit Task
      .addCase(editTask.fulfilled, (state, action) => {
        const index = state.tasks.findIndex((t) => t._id === action.payload._id);
        if (index !== -1) {
          state.tasks[index] = { ...state.tasks[index], ...action.payload };
        }
        state.error = null;
      })
      .addCase(editTask.rejected, (state, action) => {
        state.error = action.payload || "Failed to update task";
      })
      // Toggle Status
      .addCase(toggleStatus.fulfilled, (state, action) => {
        const task = state.tasks.find((t) => t._id === action.payload._id);
        if (task) {
          task.status = action.payload.status;
          task.completedAt =
            action.payload.completedAt !== undefined
              ? action.payload.completedAt
              : task.status === "completed"
              ? new Date().toISOString()
              : null;
        }
        state.error = null;
      })
      .addCase(toggleStatus.rejected, (state, action) => {
        state.error = action.payload || "Failed to update task status";
      })
      // Delete Task
      .addCase(removeTask.fulfilled, (state, action) => {
        state.tasks = state.tasks.filter((t) => t._id !== action.payload);
        state.error = null;
      })
      .addCase(removeTask.rejected, (state, action) => {
        state.error = action.payload || "Failed to delete task";
      });
  },
});

export const {
  setFilter,
  setSelectedTask,
  updateTaskScoresFromAI,
  resetTasksState,
  clearTaskError,
} = taskSlice.actions;
export default taskSlice.reducer;
