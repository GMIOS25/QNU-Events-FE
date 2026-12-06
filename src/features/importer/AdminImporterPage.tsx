import React, { useState } from 'react';
import { Building2, Users } from 'lucide-react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { OrganizationCatalogImportTab } from './OrganizationCatalogImportTab';
import type { ImporterTopTab } from './types';

export const AdminImporterPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ImporterTopTab>('catalogs');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-[#25435E]">Nhập dữ liệu hệ thống</h1>
        <p className="text-sm text-[#73899B] mt-1">
          Nhập danh mục tổ chức (Khoa, Ngành, Khóa/CTĐT, Lớp) và hồ sơ sinh viên từ tệp CSV/Excel với bước xem trước an toàn.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Phân hệ nhập dữ liệu"
        className="inline-flex p-1 rounded-xl bg-slate-100 border border-[#DCE5EE] mb-6"
      >
        <button
          id="importer-tab-catalogs"
          type="button"
          role="tab"
          aria-selected={activeTab === 'catalogs'}
          aria-controls="importer-panel-catalogs"
          onClick={() => setActiveTab('catalogs')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            activeTab === 'catalogs'
              ? 'bg-white text-[#0789B7] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-4 h-4" aria-hidden="true" />
          <span>Danh mục tổ chức</span>
        </button>

        <button
          id="importer-tab-students"
          type="button"
          role="tab"
          aria-selected={activeTab === 'students'}
          aria-controls="importer-panel-students"
          onClick={() => setActiveTab('students')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            activeTab === 'students'
              ? 'bg-white text-[#0789B7] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" aria-hidden="true" />
          <span>Sinh viên</span>
        </button>
      </div>

      {activeTab === 'catalogs' ? (
        <div id="importer-panel-catalogs" role="tabpanel" aria-labelledby="importer-tab-catalogs">
          <OrganizationCatalogImportTab />
        </div>
      ) : (
        <div id="importer-panel-students" role="tabpanel" aria-labelledby="importer-tab-students">
          <EmptyState
            icon={<Users className="w-6 h-6" aria-hidden="true" />}
            title="Phân hệ nhập hồ sơ Sinh viên (QE-62)"
            description="Khu vực nhập danh sách sinh viên hàng loạt sẽ kết nối tại tab này sau khi hoàn tất đồng bộ danh mục Khoa → Ngành → Khóa/CTĐT → Lớp."
            action={
              <Button type="button" variant="secondary" onClick={() => setActiveTab('catalogs')}>
                Quay lại Danh mục tổ chức
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
};
