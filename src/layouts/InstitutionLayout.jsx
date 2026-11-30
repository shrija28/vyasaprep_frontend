import React from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import BrandLogo from '../components/BrandLogo';
import {
  DashboardIcon,
  QuestionsIcon,
  ExamIcon,
  StudentsIcon,
  AnalyticsIcon,
  SyllabusIcon
} from '../components/icons';

const InstitutionLayout = () => {
  const institutionLinks = [
    {
      to: '/institution/dashboard',
      label: 'Dashboard',
      icon: <DashboardIcon size={18} />
    },
    {
      to: '/institution/questions',
      label: 'Questions',
      icon: <QuestionsIcon size={18} />
    },
    {
      to: '/institution/exams',
      label: 'Exams',
      icon: <ExamIcon size={18} />
    },
    {
      to: '/institution/students',
      label: 'Students',
      icon: <StudentsIcon size={18} />
    },
    {
      to: '/institution/analytics',
      label: 'Analytics',
      icon: <AnalyticsIcon size={18} />
    },
    {
      to: '/institution/syllabus',
      label: 'Syllabus',
      icon: <SyllabusIcon size={18} />
    }
  ];

  return (
    <div className="institution-layout">
      <div className="bg-mesh"></div>
      <Sidebar
        title=""
        role="Institution"
        logo={<BrandLogo size="institution" showRole role="Institution" />}
        items={institutionLinks}
        showLogout
      />
      <main className="main-content institution-portal">
        <Outlet />
      </main>
    </div>
  );
};

export default InstitutionLayout;
