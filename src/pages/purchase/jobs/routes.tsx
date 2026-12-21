// Jobs group routes (mounted by App.tsx under /p/jobs): index = J0 Jobs list (Figma 177:111151).
// The job workspace "overview" tab is exported separately: JobOverviewTab (./JobOverviewTab).
import { Route } from 'react-router-dom';
import { JobsListPage } from './JobsListPage';
import { Navigate } from 'react-router-dom';

// /p/jobs/outsourced moved to its own top-nav pill /p/outsourced (21 Dec 2026); the old path redirects.
export const JobsListRoutes = (
  <>
    <Route index element={<JobsListPage />} />
    <Route path="outsourced" element={<Navigate to="/p/outsourced" replace />} />
  </>
);
