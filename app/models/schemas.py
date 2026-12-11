from pydantic import BaseModel, EmailStr, Field
from typing import Any, Optional, List, Dict
from datetime import datetime, date

class FeatureFlags(BaseModel):
    enable_lab_orders: bool = True
    enable_prescriptions: bool = True
    enable_xray_storage: bool = True
    enable_whatsapp_receipts: bool = True
    enable_online_requests: bool = True
    enable_instalments: bool = True

class RegisterTenantRequest(BaseModel):
    name: str
    email: str
    phone: str
    password: str
    brandName: str
    primaryColor: Optional[str] = "#0D9488"
    secondaryColor: Optional[str] = "#0284C7"
    gradientColors: Optional[List[str]] = Field(default_factory=lambda: ["#FFF7ED", "#FED7AA", "#E0F2FE", "#38BDF8"])
    branchName: Optional[str] = "Main Clinic"
    branchCode: Optional[str] = "MAIN"
    features: Optional[FeatureFlags] = Field(default_factory=FeatureFlags)

class LoginRequest(BaseModel):
    identifier: str
    password: str

class UserDto(BaseModel):
    id: str
    name: str
    email: str
    phone: str
    role: str
    permissions: List[str] = []

class TenantConfigDto(BaseModel):
    brand_name: Optional[str] = "Dental Clinic"
    logo_url: Optional[str] = None
    primary_color: Optional[str] = "#0D9488"
    secondary_color: Optional[str] = "#0284C7"
    gradient_colors: Optional[List[str]] = Field(default_factory=lambda: ["#FFF7ED", "#FED7AA", "#E0F2FE", "#38BDF8"])
    rx_header_text: Optional[str] = ""
    invoice_footer_text: Optional[str] = "Thank you for choosing our clinic."
    currency_symbol: Optional[str] = "₹"
    features: FeatureFlags = Field(default_factory=FeatureFlags)

class BranchDto(BaseModel):
    id: str
    name: str
    code: str
    address: Optional[str] = ""
    phone: Optional[str] = ""

class AuthResponse(BaseModel):
    token: str
    user: UserDto
    tenant: TenantConfigDto
    branches: List[BranchDto]
    primaryBranchId: Optional[str] = None

class PatientDto(BaseModel):
    id: str
    pt_code: str
    name: str
    phone: str
    age: Optional[int] = None
    sex: Optional[str] = None
    allergies: Optional[str] = ""
    medical_history: Optional[str] = ""
    last_visit: Optional[str] = None
    total_appointments: int = 0

class CreatePatientRequest(BaseModel):
    name: str
    phone: str
    age: Optional[int] = None
    sex: Optional[str] = None
    allergies: Optional[str] = ""
    medicalHistory: Optional[str] = ""
    primaryBranchId: Optional[str] = None

class AppointmentDto(BaseModel):
    id: str
    case_id: Optional[str] = None
    treatment: str
    scheduled_at: str
    duration_minutes: int = 30
    notes: Optional[str] = ""
    status: str = "scheduled"
    patient_id: str
    pt_code: Optional[str] = None
    patient_name: str
    patient_phone: str
    patient_age: Optional[int] = None
    patient_sex: Optional[str] = None
    allergies: Optional[str] = ""
    branch_id: str
    branch_name: Optional[str] = None
    doctor_name: Optional[str] = None

class CreateAppointmentRequest(BaseModel):
    phone: str
    name: str
    age: Optional[int] = None
    sex: Optional[str] = None
    allergies: Optional[str] = ""
    branchId: str
    treatment: str
    scheduledAt: str
    durationMinutes: int = 30
    notes: Optional[str] = ""
    requestId: Optional[str] = None

class AppointmentRequestDto(BaseModel):
    id: str
    name: str
    phone: str
    preferred_date: str
    timeslot: str
    status: str
    created_at: str
    branch_name: Optional[str] = None

class CaseDto(BaseModel):
    id: str
    title: str
    notes: Optional[str] = ""
    total_cost: float = 0.0
    status: str = "open"
    created_at: Optional[str] = None

class PaymentDto(BaseModel):
    id: str
    case_id: Optional[str] = None
    receipt_no: str
    amount: float
    mode: str
    notes: Optional[str] = ""
    created_at: str
    recorded_by: Optional[str] = None

class RecordPaymentRequest(BaseModel):
    patientId: str
    caseId: Optional[str] = None
    branchId: str
    amount: float
    mode: str
    notes: Optional[str] = ""

class PendingDueDto(BaseModel):
    case_id: str
    case_title: str
    total_cost: float
    patient_id: str
    pt_code: str
    patient_name: str
    patient_phone: str
    total_paid: float
    balance_due: float

class LabOrderDto(BaseModel):
    id: str
    order_no: str
    item_type: str
    shade: Optional[str] = ""
    lab_name: Optional[str] = ""
    due_date: Optional[str] = None
    status: str = "at_lab"
    notes: Optional[str] = ""
    patient_name: Optional[str] = None
    branch_name: Optional[str] = None

class CreateLabOrderRequest(BaseModel):
    patientId: str
    branchId: str
    itemType: str
    shade: Optional[str] = ""
    labName: Optional[str] = ""
    dueDate: Optional[str] = None
    notes: Optional[str] = ""

class MedicationDto(BaseModel):
    medicine: str
    dosage: str
    timing: str
    duration: str

class PrescriptionDto(BaseModel):
    id: str
    diagnosis: Optional[str] = ""
    medications: List[MedicationDto] = []
    created_at: str
    patient_name: Optional[str] = None
    doctor_name: Optional[str] = None

class CreatePrescriptionRequest(BaseModel):
    patientId: str
    diagnosis: Optional[str] = ""
    medications: List[MedicationDto]

class PatientFileDto(BaseModel):
    id: str
    file_name: str
    file_url: str
    file_type: str = "xray"
    caption: Optional[str] = ""
    created_at: str

class UploadUrlRequest(BaseModel):
    patientId: str
    fileName: str
    fileType: Optional[str] = "xray"
    caption: Optional[str] = ""

class UploadUrlResponse(BaseModel):
    uploadUrl: str
    fileRecord: PatientFileDto
