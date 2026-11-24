import axios from 'axios';
import { User, JobApplication, NetworkContact, ApplicationStatus, Interview, RegressionModel, Batch } from '../types';

const API_URL = '/api/v1';

export const apiClient = axios.create({
    baseURL: API_URL,
    headers: {
        'Content-Type': 'application/json',
    },
});

// Add a request interceptor to include the auth token
apiClient.interceptors.request.use((config) => {
    const token = localStorage.getItem('token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
}, (error) => {
    return Promise.reject(error);
});

// Helper to transform snake_case to camelCase
const transformUser = (data: any): User => ({
    id: data.id,
    name: data.name,
    email: data.email,
    currentEducation: data.current_education,
    germanLevel: data.german_level,
    currentRole: data.current_role,
    points: data.points,
    level: data.level,
    levelName: data.level_name,
    currentStreak: data.current_streak,
    longestStreak: data.longest_streak,
    streakFreezes: data.streak_freezes ?? 0,
    searchDeadline: data.search_deadline ?? undefined,
    hiringWeeks: data.hiring_weeks ?? 6,
    paperworkWeeks: data.paperwork_weeks ?? 4,
    createdAt: data.created_at,
});

const transformApplication = (data: any): JobApplication => ({
    id: data.id,
    userId: data.user_id,
    companyName: data.company_name,
    positionTitle: data.position_title,
    location: data.location,
    jobUrl: data.job_url,
    salaryRange: data.salary_range,
    techStack: data.tech_stack,
    status: data.status,
    visaSponsorship: data.visa_sponsorship,
    germanRequirement: data.german_requirement,
    relocationSupport: data.relocation_support,
    effort: data.effort ?? 'Unknown',
    jobBoardSource: data.job_board_source,
    priorityStars: data.priority_stars,
    notes: data.notes,
    appliedDate: data.applied_date,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    referralContactId: data.referral_contact_id,
    fitScore: data.fit_score ?? undefined,
    roleType: data.role_type ?? undefined,
    cvFile: data.cv_file ?? undefined,
    coverLetterFile: data.cover_letter_file ?? undefined,
    researchFile: data.research_file ?? undefined,
    archiveDir: data.archive_dir ?? undefined,
    salaryAsk: data.salary_ask ?? undefined,
    salaryEstimated: data.salary_estimated ?? undefined,
    headsUp: data.heads_up ?? undefined,
    minutesSpent: data.minutes_spent ?? undefined,
    predictedP: data.predicted_p ?? undefined,
    batch: data.batch ?? undefined,
    connector: data.connector ?? undefined,
    history: data.history ? data.history.map((h: any) => ({
        id: h.id,
        applicationId: h.application_id,
        oldStatus: h.old_status,
        newStatus: h.new_status,
        notes: h.notes,
        changedAt: h.changed_at,
    })) : [],
});

const transformInterview = (data: any): Interview => ({
    id: data.id,
    applicationId: data.application_id,
    startsAt: data.starts_at,
    endsAt: data.ends_at ?? undefined,
    stage: data.stage ?? undefined,
    title: data.title ?? undefined,
    meetingUrl: data.meeting_url ?? undefined,
    interviewers: data.interviewers ?? undefined,
    notes: data.notes ?? undefined,
    calendarEventId: data.calendar_event_id ?? undefined,
});

const transformNetworkContact = (data: any): NetworkContact => ({
    id: data.id,
    userId: data.user_id,
    name: data.name,
    email: data.email,
    company: data.company,
    relationship: data.relationship_type,
    connectionStrength: data.connection_strength,
    lastContactDate: data.last_contact_date,
    notes: data.notes,
    applicationId: data.application_id,
    createdAt: data.created_at,
});

// Helper to transform camelCase to snake_case for sending data
const toSnakeCase = (data: any): any => {
    const result: any = {};
    for (const key in data) {
        if (Object.prototype.hasOwnProperty.call(data, key)) {
            const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
            result[snakeKey] = data[key];
        }
    }
    // Specific overrides for mismatches mostly handled by generic converter but relationship differs
    if (data.relationship) {
        result.relationship_type = data.relationship;
        delete result.relationship;
    }
    return result;
};


export const userService = {
    login: async (username: string, password: string): Promise<string> => {
        const formData = new FormData();
        formData.append('username', username);
        formData.append('password', password);
        const response = await apiClient.post('/access-token', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
        });
        return response.data.access_token;
    },
    getCurrentUser: async (): Promise<User> => {
        const response = await apiClient.get('/user/');
        return transformUser(response.data);
    },
    updateUser: async (userData: Partial<User>): Promise<User> => {
        const response = await apiClient.put('/user/', toSnakeCase(userData));
        return transformUser(response.data);
    },
};

export const modelService = {
    // null until there is a track record to fit.
    get: async (): Promise<RegressionModel | null> => (await apiClient.get('/stats/model')).data,
};

export const batchService = {
    list: async (): Promise<Batch[]> => {
        const response = await apiClient.get('/batches/');
        return response.data.map((b: any): Batch => ({
            id: b.id,
            label: b.label,
            scraped: b.scraped ?? undefined,
            ranked: b.ranked ?? undefined,
            shortlisted: b.shortlisted ?? undefined,
            excluded: b.excluded ?? undefined,
            unreachable: b.unreachable ?? undefined,
            notes: b.notes ?? undefined,
        }));
    },
};

export const applicationService = {
    getAll: async (): Promise<JobApplication[]> => {
        const response = await apiClient.get('/applications/');
        return response.data.map(transformApplication);
    },
    create: async (applicationData: Partial<JobApplication>): Promise<JobApplication> => {
        const response = await apiClient.post('/applications/', toSnakeCase(applicationData));
        return transformApplication(response.data);
    },
    update: async (id: string, applicationData: Partial<JobApplication>): Promise<JobApplication> => {
        const response = await apiClient.put(`/applications/${id}`, toSnakeCase(applicationData));
        return transformApplication(response.data);
    },
    updateStatus: async (id: string, status: ApplicationStatus, notes?: string): Promise<JobApplication> => {
        const response = await apiClient.patch(`/applications/${id}/status`, {
            new_status: status, // Matches Body(embed=True)
            notes: notes,
        });
        return transformApplication(response.data);
    },
    delete: async (id: string): Promise<void> => {
        await apiClient.delete(`/applications/${id}`);
    },
};

export const networkService = {
    getAll: async (): Promise<NetworkContact[]> => {
        const response = await apiClient.get('/network/');
        return response.data.map(transformNetworkContact);
    },
    create: async (contactData: Partial<NetworkContact>): Promise<NetworkContact> => {
        const response = await apiClient.post('/network/', toSnakeCase(contactData));
        return transformNetworkContact(response.data);
    },
    update: async (id: string, contactData: Partial<NetworkContact>): Promise<NetworkContact> => {
        const response = await apiClient.put(`/network/${id}`, toSnakeCase(contactData));
        return transformNetworkContact(response.data);
    },
    delete: async (id: string): Promise<void> => {
        await apiClient.delete(`/network/${id}`);
    },
};


export const interviewService = {
    getAll: async (): Promise<Interview[]> => {
        const response = await apiClient.get('/interviews/');
        return response.data.map(transformInterview);
    },
    create: async (interview: Omit<Interview, 'id'>): Promise<Interview> => {
        const response = await apiClient.post('/interviews/', toSnakeCase(interview));
        return transformInterview(response.data);
    },
    update: async (id: string, interview: Partial<Omit<Interview, 'id' | 'applicationId'>>): Promise<Interview> => {
        const response = await apiClient.put(`/interviews/${id}`, toSnakeCase(interview));
        return transformInterview(response.data);
    },
    delete: async (id: string): Promise<void> => {
        await apiClient.delete(`/interviews/${id}`);
    },
};

export const shareService = {
    getData: async (password: string): Promise<{ user: User; applications: any[]; contacts: any[]; interviews: Interview[] }> => {
        const response = await apiClient.post('/share/data', { password });
        return {
            user: transformUser(response.data.user),
            applications: response.data.applications.map(transformApplication),
            contacts: response.data.contacts.map(transformNetworkContact),
            interviews: (response.data.interviews ?? []).map(transformInterview),
        };
    },
};

// Unified API export
export const api = {
    getUser: userService.getCurrentUser,
    updateUser: userService.updateUser,
    getApplications: applicationService.getAll,
    createApplication: applicationService.create,
    updateApplication: applicationService.update,
    updateApplicationStatus: applicationService.updateStatus,
    deleteApplication: applicationService.delete,
    getNetworkContacts: networkService.getAll,
    createNetworkContact: networkService.create,
    updateNetworkContact: networkService.update,
    deleteNetworkContact: networkService.delete,
};
